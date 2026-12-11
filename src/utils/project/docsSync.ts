import type { Snapshot } from '@/utils/repository/snapshot'
import type { Environment, Item } from '#shared/types.ts'

import { itemsIn } from './fetchPlan'

const MAX_SLUG_LENGTH = 60

/** The file a linked collection is written to inside `docs/api`. */
export function docsFileName(name: string): string {
    const slug =
        name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, MAX_SLUG_LENGTH)
            .replace(/^-|-$/g, '') || 'collection'

    return `${slug}.collection.json`
}

/** Only one collection and what is inside it, saved at `path`. */
export function collectionSnapshot(
    items: Record<string, Item>,
    collectionId: string,
    path: string,
): Snapshot {
    const collection = items[collectionId]
    const environments: Record<string, Environment> = {}

    if (!collection) {
        return {
            items: {},
            environments,
            paths: {},
        }
    }

    return {
        items: Object.fromEntries(
            [collection, ...itemsIn(items, collectionId)].map((item) => [item.id, item]),
        ),
        environments,
        paths: { [collectionId]: path },
    }
}
