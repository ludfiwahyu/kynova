import { childrenOf } from '@/utils/collections/tree'
import type { Environment, Item, KeyValue } from '#shared/types.ts'

import type { Snapshot } from './snapshot'

export type ChangeType = 'added' | 'changed' | 'deleted'

export interface Change {
    /** `item:<id>` or `environment:<id>`. */
    key: string
    id: string
    entity: 'item' | 'environment'
    type: ChangeType
    /** The names from the collection down, joined for display. */
    name: string
    isRequest: boolean
}

export interface Comparison {
    /** Only the repository changed these. */
    incoming: Change[]
    /** Only the workspace changed these. */
    outgoing: Change[]
    /** Both did, differently. */
    conflicts: Change[]
}

const rowsOf = (rows: KeyValue[] | undefined) => rows?.map(({ id: _id, ...row }) => row) ?? []

/** The parts of a document a repository shares, as text. Order, colours and stamps are not. */
export function fingerprint(doc: Item | Environment | undefined): string {
    if (!doc) {
        return ''
    }

    if (!('kind' in doc)) {
        return JSON.stringify([doc.name, rowsOf(doc.variables)])
    }

    const shared = [doc.kind, doc.parentId, doc.name, doc.description ?? '', doc.scripts ?? {}]

    if (doc.kind === 'collection') {
        return JSON.stringify([...shared, rowsOf(doc.variables)])
    }

    if (doc.kind !== 'http') {
        return JSON.stringify(shared)
    }

    const { request } = doc

    return JSON.stringify([
        ...shared,
        request.method,
        request.url,
        rowsOf(request.params),
        rowsOf(request.headers),
        request.auth,
        request.body.type === 'urlencoded' ? rowsOf(request.body.fields) : request.body,
        rowsOf(request.pathVariables),
    ])
}

function breadcrumb(items: Record<string, Item>, item: Item): string {
    const parent = item.parentId ? items[item.parentId] : undefined

    return parent ? `${breadcrumb(items, parent)} / ${item.name}` : item.name
}

function changeOf(
    entity: Change['entity'],
    id: string,
    type: ChangeType,
    sides: Snapshot[],
): Change {
    const holder = sides.find((side) =>
        entity === 'item' ? side.items[id] : side.environments[id],
    )!
    const item = entity === 'item' ? holder.items[id] : undefined

    return {
        key: `${entity}:${id}`,
        id,
        entity,
        type,
        name: item ? breadcrumb(holder.items, item) : holder.environments[id].name,
        isRequest: item?.kind === 'http',
    }
}

function typeOf(before: string, after: string): ChangeType {
    if (!before) {
        return 'added'
    }

    return after ? 'changed' : 'deleted'
}

/** Three-way: what the workspace (`local`) and the repository (`remote`) did since `base`. */
export function compare(base: Snapshot, local: Snapshot, remote: Snapshot): Comparison {
    const result: Comparison = {
        incoming: [],
        outgoing: [],
        conflicts: [],
    }
    const entities = [
        ['item', 'items'],
        ['environment', 'environments'],
    ] as const

    for (const [entity, field] of entities) {
        const ids = new Set([base, local, remote].flatMap((side) => Object.keys(side[field])))

        for (const id of ids) {
            const was = fingerprint(base[field][id])
            const mine = fingerprint(local[field][id])
            const theirs = fingerprint(remote[field][id])

            if (mine === theirs) {
                continue
            }

            if (mine === was) {
                result.incoming.push(changeOf(entity, id, typeOf(mine, theirs), [remote, local]))
            } else if (theirs === was) {
                result.outgoing.push(changeOf(entity, id, typeOf(was, mine), [local, base]))
            } else {
                result.conflicts.push(
                    changeOf(entity, id, typeOf(mine, theirs), [local, remote, base]),
                )
            }
        }
    }

    const byName = (a: Change, b: Change) => a.name.localeCompare(b.name)

    result.incoming.sort(byName)
    result.outgoing.sort(byName)
    result.conflicts.sort(byName)

    return result
}

function removeTree(snapshot: Snapshot, id: string): void {
    for (const child of childrenOf(snapshot.items, id)) {
        removeTree(snapshot, child.id)
    }

    delete snapshot.items[id]
}

/** `target` with the chosen documents as `source` has them, and the containers they need. */
export function applyKeys(target: Snapshot, source: Snapshot, keys: string[]): Snapshot {
    const next: Snapshot = {
        items: { ...target.items },
        environments: { ...target.environments },
        paths: { ...target.paths },
    }

    for (const key of keys) {
        const [entity, ...rest] = key.split(':')
        const id = rest.join(':')

        if (entity === 'environment') {
            if (source.environments[id]) {
                next.environments[id] = source.environments[id]
            } else {
                delete next.environments[id]
            }

            continue
        }

        const item = source.items[id]

        if (!item) {
            removeTree(next, id)
            continue
        }

        // An item already there keeps its place, so a commit never reorders by the way.
        next.items[id] = target.items[id]
            ? {
                  ...item,
                  order: target.items[id].order,
              }
            : item

        for (
            let parent = source.items[item.parentId ?? ''];
            parent && !next.items[parent.id];
            parent = source.items[parent.parentId ?? '']
        ) {
            next.items[parent.id] = parent
        }
    }

    return next
}
