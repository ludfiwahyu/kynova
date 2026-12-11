/** Writes what a repository holds into the open workspace, through the ordinary sync. */
import { childrenOf, newId } from '@/utils'
import type { Change } from '@/utils/repository/compare'
import { keepEnvironmentSecrets, keepSecrets } from '@/utils/repository/secrets'
import type { Snapshot } from '@/utils/repository/snapshot'
import { MAX_NAME_LENGTH } from '#shared/limits.ts'
import type { Item } from '#shared/types.ts'

import { commit } from './sync'
import { useWorkspace } from './workspace'
import { deleteEnvironment, deleteItem, saveEnvironment, saveItem } from './workspaceActions'

/** A local collection or environment that has the name of one coming from the repository. */
export interface SameName {
    change: Change
    localId: string
    name: string
}

export type SameNameAnswer = 'replace' | 'copy'

interface Named {
    id: string
    name: string
}

export function sameNames(changes: Change[], theirs: Snapshot, known: Snapshot): SameName[] {
    const { items, environments } = useWorkspace.getState()
    const isNew = (id: string) =>
        ![theirs.items, theirs.environments, known.items, known.environments].some(
            (docs) => docs[id],
        )

    return changes
        .filter((change) => change.type === 'added')
        .flatMap((change): SameName[] => {
            const incoming =
                change.entity === 'item' ? theirs.items[change.id] : theirs.environments[change.id]

            if (change.entity === 'item' && theirs.items[change.id].kind !== 'collection') {
                return []
            }

            const locals: Named[] =
                change.entity === 'item'
                    ? Object.values(items).filter((item) => item.kind === 'collection')
                    : Object.values(environments)
            const local = locals.find((doc) => doc.name === incoming.name && isNew(doc.id))

            return local
                ? [
                      {
                          change,
                          localId: local.id,
                          name: local.name,
                      },
                  ]
                : []
        })
}

/** The local one is renamed or archived, so the repository's arrives under its own name. */
export function settleSameName(same: SameName, answer: SameNameAnswer): void {
    const copyName = `${same.name} Copy`.slice(0, MAX_NAME_LENGTH)
    const { items, environments } = useWorkspace.getState()

    if (same.change.entity === 'item') {
        if (answer === 'replace') {
            deleteItem(same.localId)
        } else {
            saveItem({
                ...items[same.localId],
                name: copyName,
            })
        }
    } else if (answer === 'replace') {
        deleteEnvironment(same.localId)
    } else {
        saveEnvironment({
            ...environments[same.localId],
            name: copyName,
        })
    }
}

function depth(items: Record<string, Item>, item: Item | undefined): number {
    return item?.parentId ? 1 + depth(items, items[item.parentId]) : 0
}

function writeItem(incoming: Item): void {
    const local = useWorkspace.getState().items[incoming.id]
    const merged = keepSecrets(incoming, local)

    if (!local) {
        saveItem(merged)

        return
    }

    const { description: _description, scripts: _scripts, ...rest } = local
    const next = {
        ...rest,
        ...merged,
        order: local.order,
        ...(local.kind === 'collection' && { sourceId: local.sourceId }),
    } as Item

    // A Save records a version in the request's history; the put after it moves and renames.
    if (local.kind === 'http' && next.kind === 'http') {
        commit({
            type: 'save',
            doc: {
                ...local,
                request: next.request,
                scripts: next.scripts,
            },
        })
    }

    saveItem(next)
}

function writeEnvironment(theirs: Snapshot, id: string): void {
    const local = useWorkspace.getState().environments[id]
    const incoming = theirs.environments[id]

    if (!incoming) {
        if (local) {
            deleteEnvironment(id)
        }

        return
    }

    saveEnvironment(
        keepEnvironmentSecrets(
            {
                ...incoming,
                color: local?.color,
            },
            local,
        ),
    )
}

/** The folders and collection above `item` that the workspace no longer has. */
function missingParents(theirs: Snapshot, item: Item): Item[] {
    const parent = theirs.items[item.parentId ?? '']

    return parent && !useWorkspace.getState().items[parent.id]
        ? [parent, ...missingParents(theirs, parent)]
        : []
}

/** Takes the repository's version of the chosen changes. Deleted items go to the Archive. */
export function applyIncoming(changes: Change[], theirs: Snapshot): void {
    const itemChanges = changes.filter((change) => change.entity === 'item')
    const chosen = itemChanges.flatMap((change) => theirs.items[change.id] ?? [])
    const parents = chosen.flatMap((item) => missingParents(theirs, item))
    const written = [...new Set([...chosen, ...parents])].sort(
        (a, b) => depth(theirs.items, a) - depth(theirs.items, b),
    )

    written.forEach(writeItem)

    const removed = new Set(
        itemChanges.filter((change) => !theirs.items[change.id]).map((change) => change.id),
    )

    for (const id of removed) {
        const { items } = useWorkspace.getState()
        const item = items[id]

        // Archiving a folder takes what is inside along.
        if (item && !removed.has(item.parentId ?? '')) {
            deleteItem(id)
        }
    }

    changes
        .filter((change) => change.entity === 'environment')
        .forEach((change) => writeEnvironment(theirs, change.id))
}

/** Keeps both: the repository's request arrives beside the local one. */
export function addBeside(change: Change, theirs: Snapshot): void {
    const incoming = theirs.items[change.id]
    const { items } = useWorkspace.getState()

    if (incoming?.kind !== 'http') {
        return
    }

    saveItem({
        ...keepSecrets(incoming, items[change.id]),
        id: newId(),
        name: `${incoming.name} (repository)`.slice(0, MAX_NAME_LENGTH),
        order: Math.max(0, ...childrenOf(items, incoming.parentId).map((item) => item.order + 1)),
    })
}
