import { CHANGE_MARK, HIDDEN_FIELDS, NOTHING } from '@/pages/repository/logic/config'
import type { ChangeRow, CommitRow, DiffText } from '@/pages/repository/types'
import { type Change, rootCollection, type Snapshot } from '@/utils'
import type { RepositoryCommit } from '#shared/repository.ts'

/** The collection a change belongs to, when the repository does not have that collection yet. */
function newCollection(change: Change, head: Snapshot, local: Snapshot) {
    const item = change.entity === 'item' ? local.items[change.id] : undefined
    const root = item ? rootCollection(local.items, item) : undefined

    return root && !head.items[root.id] ? root : undefined
}

/**
 * One row per change, except that a collection the repository has never held is one row.
 * New collections and environments start unticked, so nothing personal is committed by habit.
 */
export function toChangeRows(
    changes: Change[],
    head: Snapshot,
    local: Snapshot,
    toggled: Set<string>,
): ChangeRow[] {
    const rows = new Map<string, Omit<ChangeRow, 'isChecked' | 'checkLabel'>>()

    for (const change of changes) {
        const collection = newCollection(change, head, local)
        const id = collection ? `item:${collection.id}` : change.key
        const row = rows.get(id)

        if (row) {
            row.keys.push(change.key)
            continue
        }

        const type = collection ? 'added' : change.type

        rows.set(id, {
            keys: [change.key],
            label: collection ? `${collection.name} (new collection)` : change.name,
            type,
            mark: CHANGE_MARK[type],
        })
    }

    return [...rows].map(([id, row]) => {
        const startsOff =
            row.type === 'added' &&
            (row.label.endsWith('(new collection)') || id.startsWith('environment:'))

        return {
            ...row,
            isChecked: toggled.has(row.keys[0]) === startsOff,
            checkLabel: `Include ${row.label}`,
        }
    })
}

export function toCommitRows(log: RepositoryCommit[]): CommitRow[] {
    return log.map((commit) => ({
        id: commit.id,
        message: commit.message.split('\n')[0],
        detail: `${commit.author} · ${new Date(commit.at).toLocaleString()}`,
    }))
}

function docText(snapshot: Snapshot, key: string): string {
    const [entity, ...rest] = key.split(':')
    const id = rest.join(':')
    const doc = entity === 'item' ? snapshot.items[id] : snapshot.environments[id]

    if (!doc) {
        return NOTHING
    }

    return JSON.stringify(
        doc,
        (field, value) => (HIDDEN_FIELDS.includes(field) ? undefined : value),
        2,
    )
}

export function toDiff(row: ChangeRow, before: Snapshot, after: Snapshot): DiffText {
    return {
        title: row.label,
        before: docText(before, row.keys[0]),
        after: docText(after, row.keys[0]),
    }
}
