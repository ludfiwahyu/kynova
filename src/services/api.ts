import { API_SERVICES } from '@/constants'
import { HEADER, MIME } from '#shared/http.ts'
import { STATUS } from '#shared/http.ts'
import type { ProjectFileChanges, ProjectLink, ProjectOptions } from '#shared/project.ts'
import type {
    RepositoryAuth,
    RepositoryFileChanges,
    RepositoryFiles,
    RepositoryLogin,
    RepositoryMergeSource,
    RepositoryPull,
    RepositoryState,
} from '#shared/repository.ts'
import type { ScannedRoute, ScanResult } from '#shared/scan.ts'
import type {
    AssignableRole,
    InvitePreview,
    SendRequest,
    SendResponse,
    User,
    Workspace,
} from '#shared/types.ts'

/** A failed API call. The message comes from the server and is fit to show. */
export class ApiError extends Error {
    status: number

    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

/** Calls one of the server's addresses (`API_SERVICES`). */
async function call<T = void>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response

    try {
        response = await fetch(path, {
            method,
            headers: body === undefined ? undefined : { [HEADER.contentType]: MIME.json },
            body: body === undefined ? undefined : JSON.stringify(body),
        })
    } catch {
        throw new ApiError(0, 'Cannot reach the Kynova server. Check that it is running.')
    }

    if (response.status === 204) {
        return undefined as T
    }

    const data = await response
        .json()
        .catch(() => ({ error: 'The server sent an unreadable reply.' }))

    if (!response.ok) {
        throw new ApiError(response.status, data.error)
    }

    return data
}

/** How much of a response body has arrived, and its size when known. */
export interface SendProgress {
    received: number
    total: number | null
}

/**
 * Sends through the server and hears how much of the response has arrived as it does
 * (`/api/send/stream`, one JSON object per line).
 */
async function sendWithProgress(
    request: SendRequest,
    onProgress: (progress: SendProgress) => void,
): Promise<SendResponse> {
    let response: Response

    try {
        response = await fetch(API_SERVICES.sendStream, {
            method: 'POST',
            headers: { [HEADER.contentType]: MIME.json },
            body: JSON.stringify(request),
        })
    } catch {
        throw new ApiError(0, 'Cannot reach the Kynova server. Check that it is running.')
    }

    // Refused before it started (signed out, bad request): an ordinary JSON error.
    if (!response.ok || !response.body) {
        const data = await response
            .json()
            .catch(() => ({ error: 'The server sent an unreadable reply.' }))

        throw new ApiError(response.status, data.error)
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''

    for (;;) {
        const { done, value } = await reader.read()

        if (value) {
            buffer += value
        }

        let newline: number

        while ((newline = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newline).trim()

            buffer = buffer.slice(newline + 1)

            if (!line) {
                continue
            }

            const message = JSON.parse(line)

            if (message.progress) {
                onProgress(message.progress)
            }

            if (message.response) {
                return message.response
            }

            if (message.error) {
                throw new ApiError(message.error.status, message.error.message)
            }
        }

        if (done) {
            throw new ApiError(STATUS.badGateway, 'The server stopped before the response arrived.')
        }
    }
}

export type DatabaseKind = 'local' | 'postgres' | 'supabase'

/** A database people sign in to, as the server describes it. Never holds the password. */
export interface DatabaseStatus {
    id: string
    kind: DatabaseKind
    label: string
    detail: string
}

export interface DatabaseInput {
    url: string
    ssl: 'verify' | 'require' | 'off'
    ca?: string
}

interface Session {
    user: User | null
    workspaces: Workspace[]
}

const repository = <T = RepositoryState>(
    method: string,
    workspaceId: string,
    action = '',
    body?: unknown,
) => call<T>(method, API_SERVICES.repository(workspaceId, action), body)

export const repositoryApi = {
    state: (id: string) => repository('GET', id),
    connect: (
        id: string,
        input: {
            url: string
            branch: string
            folder: string
            auth: RepositoryAuth
        },
    ) => repository('PUT', id, '', input),
    disconnect: (id: string) => repository<void>('DELETE', id),
    login: (id: string) => repository<{ login: RepositoryLogin | null }>('GET', id, 'auth'),
    saveAuth: (id: string, auth: RepositoryAuth) => repository<void>('PUT', id, 'auth', { auth }),
    fetch: (id: string) => repository('POST', id, 'fetch', {}),
    pull: (id: string) => repository<RepositoryPull>('POST', id, 'pull', {}),
    files: (id: string, commit: string) =>
        repository<RepositoryFiles>('POST', id, 'files', { commit }),
    synced: (id: string, commit: string) => repository('POST', id, 'synced', { commit }),
    commit: (
        id: string,
        input: {
            head: string | null
            files: RepositoryFileChanges
            message: string
            mergeParent: string | null
        },
    ) => repository('POST', id, 'commit', input),
    push: (id: string) => repository('POST', id, 'push', {}),
    branch: (id: string, name: string, create: boolean) =>
        repository('POST', id, 'branch', {
            name,
            create,
        }),
    mergeSource: (id: string, branch: string) =>
        repository<RepositoryMergeSource>('POST', id, 'merge', { branch }),
}

const project = <T = ProjectLink>(
    method: string,
    workspaceId: string,
    linkId = '',
    action = '',
    body?: unknown,
) => call<T>(method, API_SERVICES.projects(workspaceId, linkId, action), body)

export const projectApi = {
    list: (id: string) => project<ProjectLink[]>('GET', id),
    link: (
        id: string,
        input: {
            folder: string
            collectionId: string
            options: ProjectOptions
            lastScan: ScannedRoute[]
        },
    ) => project('POST', id, '', '', input),
    update: (
        id: string,
        linkId: string,
        change: {
            options?: ProjectOptions
            lastScan?: ScannedRoute[]
        },
    ) => project('PATCH', id, linkId, '', change),
    unlink: (id: string, linkId: string) => project<void>('DELETE', id, linkId),
    scan: (id: string, linkId: string) => project<ScanResult>('POST', id, linkId, 'scan', {}),
    files: (id: string, linkId: string) =>
        project<Record<string, string>>('GET', id, linkId, 'files'),
    write: (
        id: string,
        linkId: string,
        changes: ProjectFileChanges,
        base: Record<string, string>,
    ) =>
        project('POST', id, linkId, 'files', {
            changes,
            base,
        }),
}

export const api = {
    me: () => call<Session>('GET', API_SERVICES.me),
    register: (email: string, name: string, password: string) =>
        call<{ user: User }>('POST', API_SERVICES.register, {
            email,
            name,
            password,
        }),
    login: (email: string, password: string) =>
        call<{ user: User }>('POST', API_SERVICES.login, {
            email,
            password,
        }),
    logout: () => call('POST', API_SERVICES.logout),

    createWorkspace: (name: string) => call<Workspace>('POST', API_SERVICES.workspaces, { name }),
    renameWorkspace: (id: string, name: string) =>
        call('PATCH', API_SERVICES.workspace(id), { name }),
    deleteWorkspace: (id: string) => call('DELETE', API_SERVICES.workspace(id)),

    setMemberRole: (workspaceId: string, userId: string, role: AssignableRole) =>
        call('PATCH', API_SERVICES.member(workspaceId, userId), { role }),
    removeMember: (workspaceId: string, userId: string) =>
        call('DELETE', API_SERVICES.member(workspaceId, userId)),

    createInvite: (workspaceId: string, role: AssignableRole) =>
        call<{ token: string }>('POST', API_SERVICES.invites(workspaceId), { role }),
    previewInvite: (token: string) => call<InvitePreview>('GET', API_SERVICES.invite(token)),
    acceptInvite: (token: string) => call<Workspace>('POST', API_SERVICES.acceptInvite(token)),

    scanProject: (workspaceId: string, path: string) =>
        call<ScanResult>('POST', API_SERVICES.scan(workspaceId), { path }),

    send: (request: SendRequest) => call<SendResponse>('POST', API_SERVICES.send, request),
    sendWithProgress,

    database: () =>
        call<{
            database: DatabaseStatus
            error?: string
        }>('GET', API_SERVICES.database),
    testDatabase: (input: DatabaseInput) =>
        call<{
            kind: DatabaseKind
            label: string
            detail: string
            version: string
        }>('POST', API_SERVICES.testDatabase, input),
    /** Switches this browser to a database, which signs it out. */
    useDatabase: (choice: { local: true } | { id: string } | DatabaseInput) =>
        call<{ database: DatabaseStatus }>('POST', API_SERVICES.useDatabase, choice),
}
