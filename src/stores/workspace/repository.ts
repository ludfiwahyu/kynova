/** The open workspace's git repository: its state, its files, and the actions on it. */
import { create } from 'zustand'

import { STORAGE_KEYS } from '@/constants'
import { repositoryApi } from '@/services'
import { applyKeys, type Change, compare, type Comparison } from '@/utils/repository/compare'
import {
    emptySnapshot,
    fileChanges,
    normalise,
    parseFiles,
    type Snapshot,
} from '@/utils/repository/snapshot'
import type { RepositoryAuth, RepositoryLogin, RepositoryState } from '#shared/repository.ts'

import {
    addBeside,
    applyIncoming,
    type SameName,
    type SameNameAnswer,
    sameNames,
    settleSameName,
} from './repositoryApply'
import { useWorkspace } from './workspace'

export type Resolution = 'theirs' | 'mine' | 'both'

/** What a pull or a merge would change, waiting for a yes. */
export interface Preview {
    kind: 'pull' | 'merge'
    /** The branch merged from. */
    from: string
    commit: string
    base: Snapshot
    theirs: Snapshot
    comparison: Comparison
}

interface RepositoryStore {
    workspaceId: string
    state: RepositoryState | null
    /** The username and address saved for this person; the token stays on the server. */
    login: RepositoryLogin | null
    base: Snapshot
    head: Snapshot
    preview: Preview | null
    /** What is running, for the buttons. */
    busy: string | null
    error: string | null
    message: string | null
}

const EMPTY: Omit<RepositoryStore, 'workspaceId'> = {
    state: null,
    login: null,
    base: emptySnapshot(),
    head: emptySnapshot(),
    preview: null,
    busy: null,
    error: null,
    message: null,
}

export const useRepository = create<RepositoryStore>(() => ({
    workspaceId: '',
    ...EMPTY,
}))

// Tokens were once kept here as plain text.
globalThis.localStorage?.removeItem(STORAGE_KEYS.repository)

async function loadLogin(workspaceId: string): Promise<void> {
    const { login } = await repositoryApi.login(workspaceId)

    if (useRepository.getState().workspaceId === workspaceId) {
        useRepository.setState({ login })
    }
}

export function saveRepositoryLogin(auth: RepositoryAuth): Promise<boolean> {
    return run('login', async (id) => {
        await repositoryApi.saveAuth(id, auth)
        await loadLogin(id)
    })
}

async function snapshotAt(workspaceId: string, commit: string | null): Promise<Snapshot> {
    // Normalised like the workspace's copy, so only real differences show.
    return commit
        ? normalise(parseFiles(await repositoryApi.files(workspaceId, commit)))
        : emptySnapshot()
}

/** Takes a new state from the server, with the files it points at. */
async function adopt(workspaceId: string, state: RepositoryState): Promise<void> {
    const head = await snapshotAt(workspaceId, state.head)
    const base = state.base === state.head ? head : await snapshotAt(workspaceId, state.base)

    if (useRepository.getState().workspaceId === workspaceId) {
        useRepository.setState({
            state,
            head,
            base,
        })
    }
}

/** Runs one action at a time, showing what is running and what went wrong. */
async function run(busy: string, work: (workspaceId: string) => Promise<string | void>) {
    const { workspaceId, busy: running } = useRepository.getState()

    if (running) {
        return false
    }

    useRepository.setState({
        busy,
        error: null,
        message: null,
    })

    try {
        const message = (await work(workspaceId)) ?? null

        useRepository.setState({
            busy: null,
            message,
        })

        return true
    } catch (error) {
        useRepository.setState({
            busy: null,
            error: (error as Error).message,
        })

        return false
    }
}

export async function loadRepository(workspaceId: string): Promise<void> {
    useRepository.setState({
        ...EMPTY,
        workspaceId,
    })
    await run('load', async () => {
        await loadLogin(workspaceId)
        await adopt(workspaceId, await repositoryApi.state(workspaceId))
    })
}

export async function refreshRepository(): Promise<void> {
    await run('load', async (id) => adopt(id, await repositoryApi.state(id)))
}

export function connectRepository(input: {
    url: string
    branch: string
    folder: string
    auth: RepositoryAuth
}): Promise<boolean> {
    return run('connect', async (id) => {
        // The login is saved even when connecting fails.
        const state = await repositoryApi.connect(id, input).finally(() => loadLogin(id))

        await adopt(id, state)

        return state.head ? 'Connected. Pull to bring the files in.' : 'Connected.'
    })
}

export function disconnectRepository(): Promise<boolean> {
    return run('disconnect', async (id) => {
        await repositoryApi.disconnect(id)
        await adopt(id, await repositoryApi.state(id))
    })
}

export function workspaceSnapshot(paths: Snapshot['paths']): Snapshot {
    const { items, environments } = useWorkspace.getState()

    return normalise({
        items,
        environments,
        paths,
    })
}

export function fetchRepository(): Promise<boolean> {
    return run('fetch', async (id) => {
        const state = await repositoryApi.fetch(id)

        await adopt(id, state)

        return state.behind
            ? `${state.behind} new commit(s). Pull to bring them in.`
            : 'No new commits on the server.'
    })
}

export function pullRepository(): Promise<boolean> {
    return run('pull', async (id) => {
        const { state, discarded } = await repositoryApi.pull(id)

        await adopt(id, state)

        const { base, head } = useRepository.getState()
        const comparison = compare(base, workspaceSnapshot(head.paths), head)
        const note = discarded
            ? `${discarded} unpushed commit(s) were dropped; their changes are still listed here. `
            : ''

        if (comparison.incoming.length + comparison.conflicts.length === 0) {
            if (state.head) {
                await adopt(id, await repositoryApi.synced(id, state.head))
            }

            if (differences(comparison).length === 0) {
                return `${note}Already up to date.`
            }
        }

        useRepository.setState({
            preview: {
                kind: 'pull',
                from: state.link!.branch,
                commit: state.head!,
                base,
                theirs: head,
                comparison,
            },
        })

        return note || undefined
    })
}

/** What only the workspace changed and the repository has too, so its version can still be taken. */
export function differences(comparison: Comparison): Change[] {
    return comparison.outgoing.filter((change) => change.type !== 'added')
}

/** Puts the chosen changes back as the repository has them. */
export function discardChanges(keys: string[]): void {
    const { base, head } = useRepository.getState()
    const { outgoing } = compare(base, workspaceSnapshot(head.paths), head)

    applyIncoming(
        outgoing.filter((change) => keys.includes(change.key)),
        base,
    )
}

export function previewMerge(branch: string): Promise<boolean> {
    return run('merge', async (id) => {
        const source = await repositoryApi.mergeSource(id, branch)
        const { head } = useRepository.getState()
        const base = await snapshotAt(id, source.base)
        const theirs = await snapshotAt(id, source.theirs)

        useRepository.setState({
            preview: {
                kind: 'merge',
                from: branch,
                commit: source.theirs,
                base,
                theirs,
                comparison: compare(base, workspaceSnapshot(head.paths), theirs),
            },
        })
    })
}

export function closePreview(): void {
    useRepository.setState({ preview: null })
}

export function previewSameNames(): SameName[] {
    const { preview, base } = useRepository.getState()

    return preview ? sameNames(preview.comparison.incoming, preview.theirs, base) : []
}

export function applyPreview(
    resolutions: Record<string, Resolution>,
    names: [SameName, SameNameAnswer][],
): Promise<boolean> {
    return run('apply', async (id) => {
        const { preview, state, head } = useRepository.getState()

        if (!preview || !state) {
            return
        }

        const { comparison, theirs } = preview
        const chosen = (change: Change) => resolutions[change.key] ?? 'mine'
        const asked = [
            ...comparison.conflicts,
            ...(preview.kind === 'pull' ? differences(comparison) : []),
        ]
        const taken = [
            ...comparison.incoming,
            ...asked.filter((change) => chosen(change) === 'theirs'),
        ]

        names.forEach(([same, answer]) => settleSameName(same, answer))
        applyIncoming(taken, theirs)
        asked
            .filter((change) => chosen(change) === 'both')
            .forEach((change) => addBeside(change, theirs))

        useRepository.setState({ preview: null })

        if (preview.kind === 'pull') {
            await adopt(id, await repositoryApi.synced(id, preview.commit))

            return 'Pulled.'
        }

        const merged = applyKeys(
            head,
            theirs,
            taken.map((change) => change.key),
        )

        await adopt(
            id,
            await repositoryApi.commit(id, {
                head: state.head,
                files: fileChanges(head, merged),
                message: `Merge ${preview.from} into ${state.link!.branch}`,
                mergeParent: preview.commit,
            }),
        )

        return 'Merged. Push to share it.'
    })
}

export function commitChanges(keys: string[], message: string): Promise<boolean> {
    return run('commit', async (id) => {
        const { state, head } = useRepository.getState()
        const next = applyKeys(head, workspaceSnapshot(head.paths), keys)

        await adopt(
            id,
            await repositoryApi.commit(id, {
                head: state!.head,
                files: fileChanges(head, next),
                message,
                mergeParent: null,
            }),
        )

        return 'Committed. Push to share it.'
    })
}

export function pushRepository(): Promise<boolean> {
    return run('push', async (id) => {
        await adopt(id, await repositoryApi.push(id))

        return 'Pushed.'
    })
}

export function switchBranch(name: string, create: boolean): Promise<boolean> {
    return run('branch', async (id) => {
        await adopt(id, await repositoryApi.branch(id, name, create))

        return create ? `Now on ${name}.` : `Now on ${name}. Pull to bring its files in.`
    })
}
