import { exportEnvironment, importFile } from '@/utils/mappers/environmentFormat'
import { exportCollection, importCollection } from '@/utils/mappers/exportFormat'
import type { RepositoryFileChanges, RepositoryFiles } from '#shared/repository.ts'
import type { Environment, Item } from '#shared/types.ts'

import { environmentWithoutSecrets, withoutSecrets } from './secrets'

/** Collections and environments, as a repository or the workspace holds them. */
export interface Snapshot {
    items: Record<string, Item>
    environments: Record<string, Environment>
    /** The file of each collection and environment, by its id. */
    paths: Record<string, string>
}

const MAX_SLUG_LENGTH = 60

export const emptySnapshot = (): Snapshot => ({
    items: {},
    environments: {},
    paths: {},
})

/** A short stable id for a node of a file that carries none. */
function hashId(text: string): string {
    let hash = 0x811c9dc5

    for (let i = 0; i < text.length; i++) {
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
    }

    return `repo-${(hash >>> 0).toString(36)}-${text.length.toString(36)}`
}

function addFile(snapshot: Snapshot, path: string, text: string): void {
    let data: any

    try {
        data = JSON.parse(text)
    } catch {
        return
    }

    const idOf = (node: any, trail: string) =>
        typeof node.id === 'string' && node.id.length <= 100 ? node.id : hashId(path + trail)

    if (typeof data?.info?.name === 'string' && Array.isArray(data.item)) {
        const [collection, ...inside] = importCollection(
            text,
            Object.keys(snapshot.paths).length,
            idOf,
        )

        if (collection.kind === 'collection') {
            delete collection.sourceId
        }

        for (const item of [collection, ...inside]) {
            snapshot.items[item.id] = item
        }

        snapshot.paths[collection.id] = path

        return
    }

    try {
        const imported = importFile(text, 0)

        if (imported.kind === 'environment') {
            const id = idOf(data, '')

            snapshot.environments[id] = {
                ...imported.environment,
                id,
            }
            snapshot.paths[id] = path
        }
    } catch {
        // Other JSON files in the folder are left alone.
    }
}

export function parseFiles(files: RepositoryFiles): Snapshot {
    const snapshot = emptySnapshot()

    for (const path of Object.keys(files).sort()) {
        addFile(snapshot, path, files[path])
    }

    return snapshot
}

const slug = (name: string) =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, MAX_SLUG_LENGTH)
        .replace(/^-|-$/g, '') || 'untitled'

function newPath(taken: Set<string>, folder: string, name: string, suffix: string): string {
    let path = `${folder}/${slug(name)}${suffix}`

    for (let number = 2; taken.has(path); number++) {
        path = `${folder}/${slug(name)}-${number}${suffix}`
    }

    taken.add(path)

    return path
}

const collectionText = (snapshot: Snapshot, id: string) =>
    exportCollection(
        Object.fromEntries(
            Object.values(snapshot.items).map((item) => [item.id, withoutSecrets(item)]),
        ),
        id,
        { withIds: true },
    )

/** Every collection and environment as the file it would be, by path. */
export function toFiles(snapshot: Snapshot): RepositoryFiles {
    const files: RepositoryFiles = {}
    const taken = new Set(Object.values(snapshot.paths))
    const collections = Object.values(snapshot.items)
        .filter((item) => item.kind === 'collection')
        .sort((a, b) => a.order - b.order)

    for (const collection of collections) {
        const path =
            snapshot.paths[collection.id] ??
            newPath(taken, 'collections', collection.name, '.collection.json')

        files[path] = `${collectionText(snapshot, collection.id)}\n`
    }

    for (const environment of Object.values(snapshot.environments)) {
        const path =
            snapshot.paths[environment.id] ??
            newPath(taken, 'environments', environment.name, '.environment.json')

        files[path] = `${exportEnvironment(environmentWithoutSecrets(environment))}\n`
    }

    return files
}

/**
 * The files to write so that a commit holding `before` holds `after`. A file whose content
 * only differs in layout is left as it was.
 */
export function fileChanges(before: Snapshot, after: Snapshot): RepositoryFileChanges {
    const old = toFiles(before)
    const next = toFiles(after)
    const changes: RepositoryFileChanges = {}

    for (const [path, text] of Object.entries(next)) {
        if (old[path] !== text) {
            changes[path] = text
        }
    }

    for (const path of Object.keys(old)) {
        if (!(path in next)) {
            changes[path] = null
        }
    }

    return changes
}

/** The snapshot as it reads after a round trip through files, so two can be compared fairly. */
export function normalise(snapshot: Snapshot): Snapshot {
    return parseFiles(toFiles(snapshot))
}
