import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import git, { type TreeEntry } from 'isomorphic-git'

import { config } from '#server/config.ts'
import { currentTarget } from '#server/database/context.ts'
import type {
    RepositoryCommit,
    RepositoryFileChanges,
    RepositoryFiles,
} from '#shared/repository.ts'

/*
 * One bare clone per workspace. Files are read from and written to git objects only, so nothing
 * from a repository is ever checked out onto the server's disk.
 */

const MAX_FILES = 500
const MAX_FILE_BYTES = 2 * 1024 * 1024
const HISTORY_DEPTH = 500

export const REMOTE = 'origin'

export function cloneDir(workspaceId: string): string {
    const name = createHash('sha256').update(`${currentTarget().id}/${workspaceId}`).digest('hex')

    return path.join(config.dataDir, 'git', name.slice(0, 32))
}

const queues = new Map<string, Promise<unknown>>()

/** Runs `work` after any other work on the same clone has finished. */
export function locked<T>(gitdir: string, work: () => Promise<T>): Promise<T> {
    const result = (queues.get(gitdir) ?? Promise.resolve()).then(work, work)

    queues.set(
        gitdir,
        result.catch(() => {}),
    )

    return result
}

export async function createClone(gitdir: string, url: string): Promise<void> {
    await removeClone(gitdir)
    await mkdir(gitdir, { recursive: true })
    await git.init({
        fs,
        gitdir,
        bare: true,
    })
    await git.addRemote({
        fs,
        gitdir,
        remote: REMOTE,
        url,
    })
}

export async function removeClone(gitdir: string): Promise<void> {
    await rm(gitdir, {
        recursive: true,
        force: true,
    })
}

export function hasClone(gitdir: string): boolean {
    return fs.existsSync(path.join(gitdir, 'HEAD'))
}

export async function resolve(gitdir: string, ref: string): Promise<string | null> {
    try {
        return await git.resolveRef({
            fs,
            gitdir,
            ref,
        })
    } catch {
        return null
    }
}

export const localRef = (branch: string) => `refs/heads/${branch}`
export const remoteRef = (branch: string) => `refs/remotes/${REMOTE}/${branch}`

export async function setRef(gitdir: string, ref: string, oid: string): Promise<void> {
    await git.writeRef({
        fs,
        gitdir,
        ref,
        value: oid,
        force: true,
    })
}

export async function hasCommit(gitdir: string, oid: string): Promise<boolean> {
    try {
        await git.readCommit({
            fs,
            gitdir,
            oid,
        })

        return true
    } catch {
        return false
    }
}

export async function mergeBase(
    gitdir: string,
    first: string | null,
    second: string | null,
): Promise<string | null> {
    if (!first || !second || !(await hasCommit(gitdir, first))) {
        return null
    }

    const [base] = await git.findMergeBase({
        fs,
        gitdir,
        oids: [first, second],
    })

    return base ?? null
}

/** The newest commits reachable from `oid`, newest first. */
export async function history(gitdir: string, oid: string | null): Promise<RepositoryCommit[]> {
    if (!oid) {
        return []
    }

    const entries = await git.log({
        fs,
        gitdir,
        ref: oid,
        depth: HISTORY_DEPTH,
    })

    return entries.map(({ oid: id, commit }) => ({
        id,
        message: commit.message.trim(),
        author: commit.author.name,
        at: commit.author.timestamp * 1000,
    }))
}

export async function branchNames(gitdir: string): Promise<string[]> {
    const local = await git.listBranches({
        fs,
        gitdir,
    })
    const remote = await git.listBranches({
        fs,
        gitdir,
        remote: REMOTE,
    })

    return [...new Set([...local, ...remote])].filter((name) => name !== 'HEAD').sort()
}

type Blobs = Map<string, TreeEntry>

/** Every file under a tree, keyed by its path from that tree. */
async function listBlobs(gitdir: string, oid: string, prefix = '', into: Blobs = new Map()) {
    const { tree } = await git.readTree({
        fs,
        gitdir,
        oid,
    })

    for (const entry of tree) {
        const name = `${prefix}${entry.path}`

        if (entry.type === 'tree') {
            await listBlobs(gitdir, entry.oid, `${name}/`, into)
        } else {
            into.set(name, entry)
        }
    }

    return into
}

async function blobsAt(gitdir: string, commit: string | null): Promise<Blobs> {
    if (!commit) {
        return new Map()
    }

    const { commit: data } = await git.readCommit({
        fs,
        gitdir,
        oid: commit,
    })

    return listBlobs(gitdir, data.tree)
}

/** The JSON files of the linked folder at a commit, keyed by their path inside that folder. */
export async function readFiles(
    gitdir: string,
    commit: string | null,
    folder: string,
): Promise<RepositoryFiles> {
    const prefix = folder ? `${folder}/` : ''
    const files: RepositoryFiles = {}

    for (const [name, entry] of await blobsAt(gitdir, commit)) {
        if (!name.startsWith(prefix) || !name.endsWith('.json')) {
            continue
        }

        const { blob } = await git.readBlob({
            fs,
            gitdir,
            oid: entry.oid,
        })

        if (blob.byteLength <= MAX_FILE_BYTES && Object.keys(files).length < MAX_FILES) {
            files[name.slice(prefix.length)] = new TextDecoder().decode(blob)
        }
    }

    return files
}

async function writeTree(gitdir: string, blobs: Blobs): Promise<string> {
    const here: TreeEntry[] = []
    const folders = new Map<string, Blobs>()

    for (const [name, entry] of blobs) {
        const slash = name.indexOf('/')

        if (slash === -1) {
            here.push({
                ...entry,
                path: name,
            })
            continue
        }

        const folder = name.slice(0, slash)
        const inside = folders.get(folder) ?? new Map()

        inside.set(name.slice(slash + 1), entry)
        folders.set(folder, inside)
    }

    for (const [folder, inside] of folders) {
        here.push({
            mode: '040000',
            path: folder,
            oid: await writeTree(gitdir, inside),
            type: 'tree',
        })
    }

    return git.writeTree({
        fs,
        gitdir,
        tree: here,
    })
}

export interface NewCommit {
    parents: string[]
    folder: string
    files: RepositoryFileChanges
    message: string
    author: {
        name: string
        email: string
    }
}

/** Writes a commit on top of the first parent with the changed files, and returns its id. */
export async function writeCommit(gitdir: string, commit: NewCommit): Promise<string> {
    const prefix = commit.folder ? `${commit.folder}/` : ''
    const blobs = await blobsAt(gitdir, commit.parents[0] ?? null)

    for (const [name, text] of Object.entries(commit.files)) {
        const full = `${prefix}${name}`

        if (text === null) {
            blobs.delete(full)
            continue
        }

        const oid = await git.writeBlob({
            fs,
            gitdir,
            blob: new TextEncoder().encode(text),
        })

        blobs.set(full, {
            mode: '100644',
            path: full,
            oid,
            type: 'blob',
        })
    }

    const signature = {
        ...commit.author,
        timestamp: Math.floor(Date.now() / 1000),
        timezoneOffset: new Date().getTimezoneOffset(),
    }

    return git.writeCommit({
        fs,
        gitdir,
        commit: {
            tree: await writeTree(gitdir, blobs),
            parent: commit.parents,
            author: signature,
            committer: signature,
            message: `${commit.message}\n`,
        },
    })
}
