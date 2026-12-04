import fs from 'node:fs'

import git from 'isomorphic-git'

import { HttpError } from '#server/http/router.ts'
import {
    loadRepositoryLink,
    saveRepositoryLink,
    type StoredRepositoryLink,
} from '#server/services/docs.ts'
import { STATUS } from '#shared/http.ts'
import type {
    RepositoryAuth,
    RepositoryFileChanges,
    RepositoryFiles,
    RepositoryMergeSource,
    RepositoryPull,
    RepositoryState,
} from '#shared/repository.ts'
import type { User } from '#shared/types.ts'

import {
    branchNames,
    cloneDir,
    createClone,
    hasClone,
    hasCommit,
    history,
    localRef,
    locked,
    mergeBase,
    readFiles,
    REMOTE,
    remoteRef,
    removeClone,
    resolve,
    setRef,
    writeCommit,
} from './store.ts'
import { repositoryUrl, transport } from './transport.ts'

const LOG_LENGTH = 30
const BRANCH_NAME = /^(?![-/.])(?!.*(\.\.|\/\/))[\w./-]{1,100}(?<![/.])$/

function badRequest(message: string): HttpError {
    return new HttpError(STATUS.badRequest, message)
}

export function branchName(value: unknown): string {
    if (typeof value !== 'string' || !BRANCH_NAME.test(value)) {
        throw badRequest('Use letters, numbers, "-", "_", "." and "/" in a branch name.')
    }

    return value
}

export function folderPath(value: unknown): string {
    const parts = String(value ?? '')
        .split('/')
        .map((part) => part.trim())
        .filter(Boolean)

    if (parts.some((part) => part === '.' || part === '..' || part === '.git')) {
        throw badRequest('That folder is not allowed.')
    }

    return parts.join('/')
}

function credentials(auth: RepositoryAuth) {
    return {
        onAuth: () => ({
            username: auth.username || auth.token,
            password: auth.token,
        }),
        onAuthFailure: () => ({ cancel: true }),
    }
}

/** What the git library throws, as a message fit to show. */
function gitError(error: unknown): HttpError {
    if (error instanceof HttpError) {
        return error
    }

    const { code, data } = error as {
        code?: string
        data?: { statusCode?: number }
    }

    if (code === 'UserCanceledError' || data?.statusCode === 401 || data?.statusCode === 403) {
        return badRequest('The git server refused the username or token.')
    }

    if (data?.statusCode === 404) {
        return badRequest('No repository at that address, or the token cannot see it.')
    }

    if (code === 'PushRejectedError') {
        return badRequest('The git server has newer commits. Pull first.')
    }

    return badRequest(`Git failed: ${(error as Error).message}`)
}

async function fetchRemote(gitdir: string, auth: RepositoryAuth): Promise<string | null> {
    try {
        const result = await git.fetch({
            fs,
            http: transport,
            gitdir,
            remote: REMOTE,
            prune: true,
            tags: false,
            singleBranch: false,
            ...credentials(auth),
        })

        return result.defaultBranch?.replace('refs/heads/', '') ?? null
    } catch (error) {
        throw gitError(error)
    }
}

async function headOf(gitdir: string, branch: string): Promise<string | null> {
    return (await resolve(gitdir, localRef(branch))) ?? resolve(gitdir, remoteRef(branch))
}

async function stateOf(gitdir: string, stored: StoredRepositoryLink): Promise<RepositoryState> {
    const { synced, ...link } = stored
    const head = await headOf(gitdir, link.branch)
    const here = await history(gitdir, head)
    const there = await history(gitdir, await resolve(gitdir, remoteRef(link.branch)))
    const hereIds = new Set(here.map((commit) => commit.id))
    const thereIds = new Set(there.map((commit) => commit.id))

    return {
        link,
        head,
        base: synced && (await hasCommit(gitdir, synced)) ? synced : null,
        ahead: here.filter((commit) => !thereIds.has(commit.id)).length,
        behind: there.filter((commit) => !hereIds.has(commit.id)).length,
        branches: await branchNames(gitdir),
        log: here.slice(0, LOG_LENGTH),
    }
}

const EMPTY_STATE: RepositoryState = {
    link: null,
    head: null,
    base: null,
    ahead: 0,
    behind: 0,
    branches: [],
    log: [],
}

/** Runs `work` on the linked clone, one at a time. Refused when nothing is linked. */
async function withLink<T>(
    workspaceId: string,
    work: (gitdir: string, link: StoredRepositoryLink) => Promise<T>,
): Promise<T> {
    const gitdir = cloneDir(workspaceId)

    return locked(gitdir, async () => {
        const link = await loadRepositoryLink(workspaceId)

        if (!link) {
            throw badRequest('This workspace has no repository.')
        }

        // A server that shares the database but has not fetched yet starts its own clone.
        if (!hasClone(gitdir)) {
            await createClone(gitdir, link.url)
        }

        return work(gitdir, link)
    })
}

export async function repositoryState(workspaceId: string): Promise<RepositoryState> {
    if (!(await loadRepositoryLink(workspaceId))) {
        return EMPTY_STATE
    }

    return withLink(workspaceId, stateOf)
}

export interface ConnectInput {
    url: string
    branch: string
    folder: string
    auth: RepositoryAuth
}

export function connectRepository(
    workspaceId: string,
    input: ConnectInput,
): Promise<RepositoryState> {
    const url = repositoryUrl(input.url).href
    const gitdir = cloneDir(workspaceId)

    return locked(gitdir, async () => {
        await createClone(gitdir, url)

        try {
            const defaultBranch = await fetchRemote(gitdir, input.auth)
            const link: StoredRepositoryLink = {
                url,
                branch: input.branch,
                folder: input.folder,
                defaultBranch: defaultBranch ?? input.branch,
                synced: null,
            }
            const remote = await resolve(gitdir, remoteRef(input.branch))

            if (remote) {
                await setRef(gitdir, localRef(input.branch), remote)
            } else if (defaultBranch) {
                const start = await resolve(gitdir, remoteRef(defaultBranch))

                if (start) {
                    await setRef(gitdir, localRef(input.branch), start)
                }
            }

            await saveRepositoryLink(workspaceId, link)

            return stateOf(gitdir, link)
        } catch (error) {
            await removeClone(gitdir)
            await saveRepositoryLink(workspaceId, null)

            throw error
        }
    })
}

export function disconnectRepository(workspaceId: string): Promise<void> {
    const gitdir = cloneDir(workspaceId)

    return locked(gitdir, async () => {
        await saveRepositoryLink(workspaceId, null)
        await removeClone(gitdir)
    })
}

/** Reads the git server's commits without moving the branch. */
export function checkRepository(
    workspaceId: string,
    auth: RepositoryAuth,
): Promise<RepositoryState> {
    return withLink(workspaceId, async (gitdir, link) => {
        await fetchRemote(gitdir, auth)

        return stateOf(gitdir, link)
    })
}

/** Fetches and moves the branch to the git server's commits. */
export function pullRepository(workspaceId: string, auth: RepositoryAuth): Promise<RepositoryPull> {
    return withLink(workspaceId, async (gitdir, link) => {
        await fetchRemote(gitdir, auth)

        const local = await resolve(gitdir, localRef(link.branch))
        const remote = await resolve(gitdir, remoteRef(link.branch))
        let discarded = 0

        if (remote && local !== remote) {
            const base = await mergeBase(gitdir, local, remote)

            if (!local || base === local) {
                await setRef(gitdir, localRef(link.branch), remote)
            } else if (base !== remote) {
                discarded = (await stateOf(gitdir, link)).ahead
                link.synced = await mergeBase(gitdir, link.synced, remote)
                await setRef(gitdir, localRef(link.branch), remote)
                await saveRepositoryLink(workspaceId, link)
            }
        }

        return {
            state: await stateOf(gitdir, link),
            discarded,
        }
    })
}

export function repositoryFiles(workspaceId: string, commit: string): Promise<RepositoryFiles> {
    return withLink(workspaceId, async (gitdir, link) => {
        if (!(await hasCommit(gitdir, commit))) {
            throw badRequest('That commit is not here. Pull first.')
        }

        return readFiles(gitdir, commit, link.folder)
    })
}

/** Records that the workspace now agrees with a commit. */
export function markSynced(workspaceId: string, commit: string): Promise<RepositoryState> {
    return withLink(workspaceId, async (gitdir, link) => {
        if (!(await hasCommit(gitdir, commit))) {
            throw badRequest('That commit is not here. Pull first.')
        }

        link.synced = commit
        await saveRepositoryLink(workspaceId, link)

        return stateOf(gitdir, link)
    })
}

export interface CommitInput {
    /** The commit the changes were computed against. */
    head: string | null
    files: RepositoryFileChanges
    message: string
    /** The other branch's commit, for a merge. */
    mergeParent: string | null
}

export function commitRepository(
    workspaceId: string,
    user: User,
    input: CommitInput,
): Promise<RepositoryState> {
    return withLink(workspaceId, async (gitdir, link) => {
        const head = await headOf(gitdir, link.branch)

        if (head !== input.head) {
            throw badRequest('Someone else changed the branch meanwhile. Try again.')
        }

        if (!input.mergeParent && Object.keys(input.files).length === 0) {
            throw badRequest('There is nothing to commit.')
        }

        if (input.mergeParent && !(await hasCommit(gitdir, input.mergeParent))) {
            throw badRequest('The branch to merge is not here. Pull first.')
        }

        const oid = await writeCommit(gitdir, {
            parents: [head, input.mergeParent].filter((parent) => parent !== null),
            folder: link.folder,
            files: input.files,
            message: input.message,
            author: {
                name: user.name,
                email: user.email,
            },
        })

        await setRef(gitdir, localRef(link.branch), oid)
        link.synced = oid
        await saveRepositoryLink(workspaceId, link)

        return stateOf(gitdir, link)
    })
}

export function pushRepository(
    workspaceId: string,
    auth: RepositoryAuth,
): Promise<RepositoryState> {
    return withLink(workspaceId, async (gitdir, link) => {
        const local = await resolve(gitdir, localRef(link.branch))

        if (!local) {
            throw badRequest('There is nothing to push.')
        }

        try {
            await git.push({
                fs,
                http: transport,
                gitdir,
                remote: REMOTE,
                ref: link.branch,
                remoteRef: link.branch,
                ...credentials(auth),
            })
        } catch (error) {
            throw gitError(error)
        }

        await setRef(gitdir, remoteRef(link.branch), local)

        return stateOf(gitdir, link)
    })
}

/** Switches the workspace to another branch, or starts one from the current commit. */
export function switchBranch(
    workspaceId: string,
    name: string,
    create: boolean,
): Promise<RepositoryState> {
    return withLink(workspaceId, async (gitdir, link) => {
        const existing = await headOf(gitdir, name)

        if (create && existing) {
            throw badRequest('A branch with that name already exists.')
        }

        const head = create ? await headOf(gitdir, link.branch) : existing

        if (!head) {
            throw badRequest(
                create ? 'Commit something before branching.' : 'There is no such branch.',
            )
        }

        await setRef(gitdir, localRef(name), head)
        link.synced = await mergeBase(gitdir, link.synced, head)
        link.branch = name
        await saveRepositoryLink(workspaceId, link)

        return stateOf(gitdir, link)
    })
}

export function mergeSource(workspaceId: string, name: string): Promise<RepositoryMergeSource> {
    return withLink(workspaceId, async (gitdir, link) => {
        const theirs =
            (await resolve(gitdir, remoteRef(name))) ?? (await resolve(gitdir, localRef(name)))
        const head = await headOf(gitdir, link.branch)

        if (!theirs || !head) {
            throw badRequest('There is nothing to merge from that branch.')
        }

        const base = await mergeBase(gitdir, head, theirs)

        if (base === theirs) {
            throw badRequest(`"${name}" is already merged.`)
        }

        return {
            base,
            theirs,
        }
    })
}
