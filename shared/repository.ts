/** The git repository a workspace shares its collections and environments through. */
export interface RepositoryLink {
    url: string
    branch: string
    /** The folder inside the repository, `''` for its root. */
    folder: string
    /** The branch pull requests go to. */
    defaultBranch: string
}

/** Sent with each request that reaches the git server; the Kynova server never stores it. */
export interface RepositoryAuth {
    username: string
    token: string
}

export interface RepositoryCommit {
    id: string
    message: string
    author: string
    at: number
}

export interface RepositoryState {
    link: RepositoryLink | null
    /** The branch's newest commit here, `null` for an empty repository. */
    head: string | null
    /** The commit this workspace last agreed with. */
    base: string | null
    /** Commits here that are not pushed yet. */
    ahead: number
    /** Commits fetched from the git server that this branch does not have. */
    behind: number
    branches: string[]
    log: RepositoryCommit[]
}

export interface RepositoryPull {
    state: RepositoryState
    /** Unpushed commits dropped because the git server moved on; their content stays in the workspace. */
    discarded: number
}

export interface RepositoryMergeSource {
    base: string | null
    theirs: string
}

/** Paths inside the linked folder to file text; `null` deletes a file. */
export type RepositoryFileChanges = Record<string, string | null>

export type RepositoryFiles = Record<string, string>
