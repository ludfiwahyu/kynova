import { newHttpRequest } from '@/constants'
import { newId } from '@/utils/common/id'
import { MAX_NAME_LENGTH } from '#shared/limits.ts'
import type { ProjectOptions } from '#shared/project.ts'
import type { ScannedRoute } from '#shared/scan.ts'
import type { FolderItem, HttpItem, Item } from '#shared/types.ts'

import { baseUrlVariable, generatedRequest } from './generate'

const SKIPPED_SEGMENT = /^(?:api|v\d+|rest)$/i

/** The folder a route goes in: its first path segment past `api` and `v1`, or none. */
export function groupOf(path: string): string {
    const segment = path
        .split('/')
        .find((part) => part && !SKIPPED_SEGMENT.test(part) && !part.startsWith(':'))

    return segment ?? ''
}

export function newRequestItem(
    route: ScannedRoute,
    parentId: string,
    order: number,
    options: ProjectOptions,
): HttpItem {
    const { description, ...generated } = generatedRequest(route, options.ruleComments)

    return {
        id: newId(),
        kind: 'http',
        parentId,
        name: route.path.slice(0, MAX_NAME_LENGTH),
        order,
        description,
        request: {
            ...newHttpRequest(),
            ...generated,
        },
    }
}

/**
 * Places new routes: under `parentOf(route)`, and with grouping on, in a folder per resource
 * (an existing one of that name, or a new one). Returns the folders and requests to save.
 */
export function placeRoutes(
    routes: ScannedRoute[],
    collectionId: string,
    existing: Item[],
    options: ProjectOptions,
): Item[] {
    const folders = new Map<string, FolderItem>()
    const created: Item[] = []
    const nextOrder = new Map<string, number>()
    const orderIn = (parentId: string) => {
        const order =
            nextOrder.get(parentId) ??
            Math.max(
                -1,
                ...existing.filter((item) => item.parentId === parentId).map((item) => item.order),
            ) + 1

        nextOrder.set(parentId, order + 1)

        return order
    }

    for (const item of existing) {
        if (item.kind === 'folder' && item.parentId === collectionId) {
            folders.set(item.name.toLowerCase(), item)
        }
    }

    for (const route of routes) {
        const group = options.groupByResource ? groupOf(route.path) : ''
        let folder = group ? folders.get(group.toLowerCase()) : undefined

        if (group && !folder) {
            folder = {
                id: newId(),
                kind: 'folder',
                parentId: collectionId,
                name: group.slice(0, MAX_NAME_LENGTH),
                order: orderIn(collectionId),
            }
            folders.set(group.toLowerCase(), folder)
            created.push(folder)
        }

        const parentId = folder?.id ?? collectionId

        created.push(newRequestItem(route, parentId, orderIn(parentId), options))
    }

    return created
}

/** A new collection for scanned routes, with a `baseUrl` variable. */
export function buildProjectItems(
    name: string,
    routes: ScannedRoute[],
    baseUrl: string,
    order: number,
    options: ProjectOptions,
): Item[] {
    const collection: Item = {
        id: newId(),
        kind: 'collection',
        parentId: null,
        name: name.slice(0, MAX_NAME_LENGTH),
        order,
        variables: [baseUrlVariable(baseUrl)],
    }

    return [collection, ...placeRoutes(routes, collection.id, [], options)]
}
