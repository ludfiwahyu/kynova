import { randomUUID } from 'node:crypto'

import { HttpError } from '#server/http/router.ts'
import {
    loadDoc,
    loadProjectLinks,
    removeProjectLink,
    saveProjectLink,
} from '#server/services/docs.ts'
import { scanProject } from '#server/services/scan/index.ts'
import { openRoot } from '#server/services/scan/walk.ts'
import { STATUS } from '#shared/http.ts'
import {
    PROJECT_DOCS_PATH,
    type ProjectFileChanges,
    type ProjectLink,
    type ProjectOptions,
} from '#shared/project.ts'
import type { ScannedRoute, ScanResult } from '#shared/scan.ts'

import { docsFolder, readDocs, writeDocs } from './files.ts'
import { ignoreLocally } from './gitIgnore.ts'

export async function findLink(workspaceId: string, id: string): Promise<ProjectLink> {
    const link = (await loadProjectLinks(workspaceId)).find((candidate) => candidate.id === id)

    if (!link) {
        throw new HttpError(STATUS.notFound, 'That project is not linked any more.')
    }

    return link
}

/** Links a project folder to a collection: makes `docs/api` and ignores it on this machine. */
export async function linkProject(
    workspaceId: string,
    input: {
        folder: string
        collectionId: string
        options: ProjectOptions
        lastScan: ScannedRoute[] | null
    },
): Promise<ProjectLink> {
    const folder = await openRoot(input.folder)
    const collection = await loadDoc(workspaceId, 'items', input.collectionId)

    if (collection?.kind !== 'collection') {
        throw new HttpError(STATUS.badRequest, 'Choose a collection of this workspace.')
    }

    const links = await loadProjectLinks(workspaceId)

    if (links.some((link) => link.collectionId === input.collectionId)) {
        throw new HttpError(STATUS.conflict, 'That collection is already linked to a project.')
    }

    await docsFolder(folder)

    const link: ProjectLink = {
        id: randomUUID(),
        collectionId: input.collectionId,
        folder,
        options: input.options,
        base: {},
        lastScan: input.lastScan,
        ignore: await ignoreLocally(folder, PROJECT_DOCS_PATH),
        linkedAt: Date.now(),
        syncedAt: null,
        fetchedAt: input.lastScan ? Date.now() : null,
    }

    await saveProjectLink(workspaceId, link)

    return link
}

export async function updateLink(
    workspaceId: string,
    id: string,
    change: Partial<Pick<ProjectLink, 'options' | 'lastScan'>>,
): Promise<ProjectLink> {
    const link = await findLink(workspaceId, id)
    const next: ProjectLink = {
        ...link,
        ...(change.options && { options: change.options }),
        ...(change.lastScan && {
            lastScan: change.lastScan,
            fetchedAt: Date.now(),
        }),
    }

    await saveProjectLink(workspaceId, next)

    return next
}

/** Forgets the link. The project's files, `docs/api` included, stay as they are. */
export async function unlinkProject(workspaceId: string, id: string): Promise<void> {
    await findLink(workspaceId, id)
    await removeProjectLink(workspaceId, id)
}

export async function scanLinked(workspaceId: string, id: string): Promise<ScanResult> {
    return scanProject((await findLink(workspaceId, id)).folder)
}

export async function linkedFiles(
    workspaceId: string,
    id: string,
): Promise<Record<string, string>> {
    return readDocs((await findLink(workspaceId, id)).folder)
}

/** Writes the sync's result to `docs/api` and keeps the files it now holds as the next base. */
export async function writeLinkedFiles(
    workspaceId: string,
    id: string,
    changes: ProjectFileChanges,
    base: Record<string, string>,
): Promise<ProjectLink> {
    const link = await findLink(workspaceId, id)

    await writeDocs(link.folder, changes)

    const next: ProjectLink = {
        ...link,
        base,
        syncedAt: Date.now(),
    }

    await saveProjectLink(workspaceId, next)

    return next
}
