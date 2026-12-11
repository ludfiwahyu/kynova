import { create } from 'zustand'

import { ApiError, projectApi } from '@/services'
import { collectionSnapshot, docsFileName, fetchedItems, type FetchPlan, planFetch } from '@/utils'
import { applyKeys, type Change, compare, type Comparison } from '@/utils/repository/compare'
import {
    fileChanges,
    normalise,
    parseFiles,
    type Snapshot,
    toFiles,
} from '@/utils/repository/snapshot'
import { STATUS } from '#shared/http.ts'
import type { ProjectLink, ProjectOptions } from '#shared/project.ts'
import type { ScannedRoute } from '#shared/scan.ts'

import type { Resolution } from './repository'
import { addBeside, applyIncoming } from './repositoryApply'
import { useWorkspace } from './workspace'
import { deleteItem, saveItems } from './workspaceActions'

export interface FetchPreview {
    linkId: string
    plan: FetchPlan
}

/** What a sync between the database and `docs/api` would do, waiting for a yes. */
export interface SyncPreview {
    linkId: string
    collectionName: string
    /** The `docs/api` side, the local side, and the base they both came from. */
    theirs: Snapshot
    local: Snapshot
    comparison: Comparison
}

interface ProjectStore {
    workspaceId: string
    links: ProjectLink[]
    /** False when this server does not read project folders. */
    isAllowed: boolean
    busy: string | null
    error: string | null
    message: string | null
    fetchPreview: FetchPreview | null
    syncPreview: SyncPreview | null
}

const EMPTY: Omit<ProjectStore, 'workspaceId'> = {
    links: [],
    isAllowed: true,
    busy: null,
    error: null,
    message: null,
    fetchPreview: null,
    syncPreview: null,
}

export const useProjects = create<ProjectStore>(() => ({
    workspaceId: '',
    ...EMPTY,
}))

const linkOf = (id: string) => useProjects.getState().links.find((link) => link.id === id)

function keepLink(link: ProjectLink): void {
    useProjects.setState(({ links }) => ({
        links: links.some((candidate) => candidate.id === link.id)
            ? links.map((candidate) => (candidate.id === link.id ? link : candidate))
            : [...links, link],
    }))
}

/** Runs one action at a time, showing what is running and what went wrong. */
async function run(busy: string, work: (workspaceId: string) => Promise<string | void>) {
    const { workspaceId, busy: running } = useProjects.getState()

    if (running) {
        return false
    }

    useProjects.setState({
        busy,
        error: null,
        message: null,
    })

    try {
        const message = (await work(workspaceId)) ?? null

        useProjects.setState({
            busy: null,
            message,
        })

        return true
    } catch (error) {
        useProjects.setState({
            busy: null,
            error: (error as Error).message,
        })

        return false
    }
}

export async function loadProjects(workspaceId: string): Promise<void> {
    useProjects.setState({
        ...EMPTY,
        workspaceId,
    })

    try {
        const links = await projectApi.list(workspaceId)

        if (useProjects.getState().workspaceId === workspaceId) {
            useProjects.setState({ links })
        }
    } catch (error) {
        // Viewers and servers that do not read folders simply have no projects here.
        const status = error instanceof ApiError ? error.status : 0

        useProjects.setState({ isAllowed: status !== STATUS.forbidden })
    }
}

// ===================================================================
//
//   Sync between the database and docs/api
//
// ===================================================================

/** Reads both sides and compares them against the last sync. */
async function prepareSync(workspaceId: string, link: ProjectLink): Promise<SyncPreview> {
    const { items } = useWorkspace.getState()
    const collection = items[link.collectionId]

    if (collection?.kind !== 'collection') {
        throw new Error('The linked collection is gone. Unlink the project, or link it again.')
    }

    const files = await projectApi.files(workspaceId, link.id)
    const docs = parseFiles(files)
    const base = parseFiles(link.base)
    const path =
        docs.paths[link.collectionId] ??
        base.paths[link.collectionId] ??
        docsFileName(collection.name)
    const only = (snapshot: Snapshot) =>
        normalise(collectionSnapshot(snapshot.items, link.collectionId, path))

    const theirs = only(docs)
    const local = only({
        items,
        environments: {},
        paths: {},
    })

    return {
        linkId: link.id,
        collectionName: collection.name,
        theirs,
        local,
        comparison: compare(only(base), local, theirs),
    }
}

/** Takes the chosen `docs/api` changes into the database and writes the rest to `docs/api`. */
async function finishSync(
    workspaceId: string,
    preview: SyncPreview,
    resolutions: Record<string, Resolution>,
): Promise<string> {
    const { comparison, theirs, local } = preview
    const chosen = (change: Change) => resolutions[change.key] ?? 'mine'
    const taken = [
        ...comparison.incoming,
        ...comparison.conflicts.filter((change) => chosen(change) === 'theirs'),
    ]

    applyIncoming(taken, theirs)
    comparison.conflicts
        .filter((change) => chosen(change) === 'both')
        .forEach((change) => addBeside(change, theirs))

    const final = applyKeys(
        local,
        theirs,
        taken.map((change) => change.key),
    )
    const changes = fileChanges(theirs, final)
    const written = Object.keys(changes).length

    keepLink(await projectApi.write(workspaceId, preview.linkId, changes, toFiles(final)))

    if (taken.length === 0 && written === 0) {
        return 'Database and docs/api already match.'
    }

    return `Synced: ${taken.length} change(s) from docs/api, ${written} file(s) written.`
}

/** Syncs at once when only one side changed nothing it would overwrite; otherwise shows a preview. */
export function syncProject(linkId: string): Promise<boolean> {
    return run('sync', async (workspaceId) => {
        const link = linkOf(linkId)

        if (!link) {
            return
        }

        const preview = await prepareSync(workspaceId, link)
        const { incoming, conflicts } = preview.comparison

        if (incoming.length + conflicts.length === 0) {
            return finishSync(workspaceId, preview, {})
        }

        useProjects.setState({ syncPreview: preview })
    })
}

export function applySync(resolutions: Record<string, Resolution>): Promise<boolean> {
    return run('sync', async (workspaceId) => {
        const preview = useProjects.getState().syncPreview

        if (!preview) {
            return
        }

        useProjects.setState({ syncPreview: null })

        return finishSync(workspaceId, preview, resolutions)
    })
}

export function closeSyncPreview(): void {
    useProjects.setState({ syncPreview: null })
}

// ===================================================================
//
//   Linking and fetching from the code
//
// ===================================================================

/** Links a folder to a collection made from its scan, then writes `docs/api`. */
export async function linkProject(input: {
    folder: string
    collectionId: string
    options: ProjectOptions
    lastScan: ScannedRoute[]
}): Promise<boolean> {
    let linkId = ''
    const linked = await run('link', async (workspaceId) => {
        const link = await projectApi.link(workspaceId, input)

        keepLink(link)
        linkId = link.id
    })

    return linked && syncProject(linkId)
}

export function fetchProject(linkId: string): Promise<boolean> {
    return run('fetch', async (workspaceId) => {
        const link = linkOf(linkId)

        if (!link) {
            return
        }

        const { routes, notes } = await projectApi.scan(workspaceId, linkId)
        const plan = planFetch(
            useWorkspace.getState().items,
            link.collectionId,
            link.lastScan,
            routes,
            link.options,
        )
        const count =
            plan.added.length + plan.updated.length + plan.edited.length + plan.gone.length

        if (count > 0) {
            useProjects.setState({
                fetchPreview: {
                    linkId,
                    plan,
                },
            })

            return notes.join(' ') || undefined
        }

        keepLink(await projectApi.update(workspaceId, linkId, { lastScan: routes }))

        return 'The collection already matches the code.'
    })
}

export function applyFetch(choice: {
    takeEdited: Set<string>
    archiveGone: Set<string>
    groupByResource: boolean
}): Promise<boolean> {
    return run('fetch', async (workspaceId) => {
        const preview = useProjects.getState().fetchPreview
        const link = preview && linkOf(preview.linkId)

        if (!preview || !link) {
            return
        }

        const { items } = useWorkspace.getState()
        const saved = fetchedItems(preview.plan, items, link.collectionId, choice.takeEdited, {
            ...link.options,
            groupByResource: choice.groupByResource,
        })

        useProjects.setState({ fetchPreview: null })
        saveItems(saved)
        choice.archiveGone.forEach(deleteItem)
        keepLink(await projectApi.update(workspaceId, link.id, { lastScan: preview.plan.routes }))

        return 'Fetched from the code. Sync to write docs/api.'
    })
}

export function closeFetchPreview(): void {
    useProjects.setState({ fetchPreview: null })
}

export function setProjectOptions(linkId: string, options: ProjectOptions): Promise<boolean> {
    return run('options', async (workspaceId) => {
        keepLink(await projectApi.update(workspaceId, linkId, { options }))
    })
}

export function unlinkProject(linkId: string): Promise<boolean> {
    return run('unlink', async (workspaceId) => {
        await projectApi.unlink(workspaceId, linkId)
        useProjects.setState(({ links }) => ({
            links: links.filter((link) => link.id !== linkId),
        }))

        return 'Unlinked. The files in the project stay as they are.'
    })
}
