import { syncPathVariables } from '@/utils/request/url'
import type { ProjectOptions } from '#shared/project.ts'
import type { ScannedRoute } from '#shared/scan.ts'
import type { Body, HttpItem, Item } from '#shared/types.ts'

import { placeRoutes } from './build'
import { type GeneratedRequest, generatedRequest, requestPath, routeKey } from './generate'

export interface PlannedChange {
    id: string
    name: string
    /** The request with the generated parts written in. */
    next: HttpItem
    /** What changes, in words: `body`, `docs`, `path variables`. */
    parts: string[]
}

/** What a fetch would do to a linked collection, waiting for a yes. */
export interface FetchPlan {
    /** Routes the collection has no request for. */
    added: ScannedRoute[]
    /** Requests whose generated parts changed and that nobody edited. */
    updated: PlannedChange[]
    /** Requests someone edited whose generated parts changed in the code too; kept unless chosen. */
    edited: PlannedChange[]
    /** Requests a fetch made whose route is gone from the code; kept unless chosen. */
    gone: {
        id: string
        name: string
    }[]
    routes: ScannedRoute[]
}

/** Everything inside a collection, the collection itself excluded. */
export function itemsIn(items: Record<string, Item>, collectionId: string): Item[] {
    const inside = new Set([collectionId])
    const found: Item[] = []
    let grew = true

    while (grew) {
        grew = false

        for (const item of Object.values(items)) {
            if (item.parentId && inside.has(item.parentId) && !inside.has(item.id)) {
                inside.add(item.id)
                found.push(item)
                grew = true
            }
        }
    }

    return found
}

function bodyText(body: Body): string | null {
    if (body.type === 'raw') {
        return body.text
    }

    return body.type === 'none' ? '' : null
}

const isBlank = (body: Body) =>
    body.type === 'none' || (body.type === 'raw' && ['', '{}'].includes(body.text.trim()))

/**
 * Compares one part: written when it is what the last fetch generated (with or without
 * comments) or empty; otherwise it is someone's edit, offered only when the code changed too.
 */
function comparePart<T>(
    current: T,
    next: T,
    previous: T[],
    same: (a: T, b: T) => boolean,
    isEmpty: boolean,
): 'none' | 'write' | 'offer' {
    if (same(current, next)) {
        return 'none'
    }

    if (isEmpty || previous.some((value) => same(value, current))) {
        return 'write'
    }

    return previous.length === 0 || previous.some((value) => !same(value, next)) ? 'offer' : 'none'
}

function planRequest(
    item: HttpItem,
    route: ScannedRoute,
    previous: ScannedRoute | undefined,
    options: ProjectOptions,
): { change: PlannedChange;
isEdited: boolean } | null {
    const generated = generatedRequest(route, options.ruleComments)
    const before: GeneratedRequest[] = previous
        ? [generatedRequest(previous, true), generatedRequest(previous, false)]
        : []
    const sameBody = (a: Body, b: Body) => bodyText(a) === bodyText(b)
    const body = comparePart(
        item.request.body,
        generated.body,
        before.map((old) => old.body),
        sameBody,
        isBlank(item.request.body) && generated.body.type !== 'none',
    )
    const docs = comparePart(
        item.description ?? '',
        generated.description,
        before.map((old) => old.description),
        (a, b) => a === b,
        !item.description,
    )
    // A variable renamed in the code renames it here only while the address is still the scan's own.
    const path = requestPath(item.request.url)
    const isRenamed = previous !== undefined && path === previous.path && path !== route.path
    const url = isRenamed ? item.request.url.replace(path, route.path) : item.request.url
    const parts = [
        body !== 'none' && 'body',
        docs !== 'none' && 'docs',
        isRenamed && 'address',
    ].filter((part): part is string => Boolean(part))

    if (parts.length === 0) {
        return null
    }

    return {
        isEdited: body === 'offer' || docs === 'offer',
        change: {
            id: item.id,
            name: item.name,
            parts,
            next: {
                ...item,
                ...(isRenamed && item.name === previous.path && { name: route.path }),
                ...(docs !== 'none' && { description: generated.description }),
                request: {
                    ...item.request,
                    ...(body !== 'none' && { body: generated.body }),
                    url,
                    pathVariables: syncPathVariables(url, item.request.pathVariables),
                },
            },
        },
    }
}

export function planFetch(
    items: Record<string, Item>,
    collectionId: string,
    lastScan: ScannedRoute[] | null,
    routes: ScannedRoute[],
    options: ProjectOptions,
): FetchPlan {
    const requests = new Map<string, HttpItem>()

    for (const item of itemsIn(items, collectionId)) {
        const path = item.kind === 'http' ? requestPath(item.request.url) : null

        if (item.kind === 'http' && path) {
            const key = routeKey(item.request.method, path)

            if (!requests.has(key)) {
                requests.set(key, item)
            }
        }
    }

    const previous = new Map(
        (lastScan ?? []).map((route) => [routeKey(route.method, route.path), route]),
    )
    const found = new Set(routes.map((route) => routeKey(route.method, route.path)))
    const plan: FetchPlan = {
        added: [],
        updated: [],
        edited: [],
        gone: [],
        routes,
    }

    for (const route of routes) {
        const key = routeKey(route.method, route.path)
        const item = requests.get(key)

        if (!item) {
            plan.added.push(route)
            continue
        }

        const planned = planRequest(item, route, previous.get(key), options)

        if (planned) {
            ;(planned.isEdited ? plan.edited : plan.updated).push(planned.change)
        }
    }

    for (const [key, item] of requests) {
        if (previous.has(key) && !found.has(key)) {
            plan.gone.push({
                id: item.id,
                name: `${item.request.method} ${item.name}`,
            })
        }
    }

    return plan
}

/** The items to save for a plan: every update, the chosen edited ones, and the new routes placed. */
export function fetchedItems(
    plan: FetchPlan,
    items: Record<string, Item>,
    collectionId: string,
    takeEdited: Set<string>,
    options: ProjectOptions,
): Item[] {
    return [
        ...plan.updated.map((change) => change.next),
        ...plan.edited.filter((change) => takeEdited.has(change.id)).map((change) => change.next),
        ...placeRoutes(plan.added, collectionId, itemsIn(items, collectionId), options),
    ]
}
