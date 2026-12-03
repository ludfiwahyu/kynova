import { HttpError, readJson, route, stringField } from '#server/http/router.ts'
import { requireUser } from '#server/services/auth.ts'
import {
    branchName,
    commitRepository,
    connectRepository,
    disconnectRepository,
    folderPath,
    markSynced,
    mergeSource,
    pullRepository,
    pushRepository,
    repositoryFiles,
    repositoryState,
    switchBranch,
} from '#server/services/git/repository.ts'
import { requireRole } from '#server/services/workspaces.ts'
import { STATUS } from '#shared/http.ts'
import type { RepositoryAuth, RepositoryFileChanges } from '#shared/repository.ts'
import type { Role } from '#shared/types.ts'

const MAX_URL_LENGTH = 2000
const MAX_TOKEN_LENGTH = 500
const MAX_MESSAGE_LENGTH = 2000

type Request = Parameters<Parameters<typeof route>[2]>[0]

/** The signed-in person and the JSON body, once their role in the workspace is enough. */
async function member({ req, params }: Request, role: Role) {
    const user = await requireUser(req)

    await requireRole(params.id, user.id, role)

    return {
        user,
        body: req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req),
    }
}

function authField(body: Record<string, unknown>): RepositoryAuth {
    const auth = (body.auth ?? {}) as Partial<RepositoryAuth>

    if (typeof auth.token !== 'string' || !auth.token || auth.token.length > MAX_TOKEN_LENGTH) {
        throw new HttpError(STATUS.badRequest, 'Enter your access token for this repository.')
    }

    return {
        username: String(auth.username ?? '').slice(0, MAX_TOKEN_LENGTH),
        token: auth.token,
    }
}

/** Only plain paths inside the linked folder, ending in `.json`. */
function fileChanges(value: unknown): RepositoryFileChanges {
    const entries = Object.entries((value ?? {}) as Record<string, unknown>)
    const isSafe = ([name, text]: [string, unknown]) =>
        name.endsWith('.json') &&
        !name.includes('\\') &&
        name.split('/').every((part) => part && !part.startsWith('.')) &&
        (text === null || typeof text === 'string')

    if (!entries.every(isSafe)) {
        throw new HttpError(STATUS.badRequest, 'Those files are not valid.')
    }

    return Object.fromEntries(entries) as RepositoryFileChanges
}

const base = '/api/workspaces/:id/repository'

export const repositoryRoutes = [
    route('GET', base, async (request) => {
        await member(request, 'viewer')

        return repositoryState(request.params.id)
    }),

    route('PUT', base, async (request) => {
        const { body } = await member(request, 'owner')

        return connectRepository(request.params.id, {
            url: stringField(body, 'url', MAX_URL_LENGTH),
            branch: branchName(body.branch),
            folder: folderPath(body.folder),
            auth: authField(body),
        })
    }),

    route('DELETE', base, async (request) => {
        await member(request, 'owner')
        await disconnectRepository(request.params.id)
    }),

    route('POST', `${base}/pull`, async (request) => {
        const { body } = await member(request, 'editor')

        return pullRepository(request.params.id, authField(body))
    }),

    route('POST', `${base}/files`, async (request) => {
        const { body } = await member(request, 'viewer')

        return repositoryFiles(request.params.id, stringField(body, 'commit'))
    }),

    route('POST', `${base}/synced`, async (request) => {
        const { body } = await member(request, 'editor')

        return markSynced(request.params.id, stringField(body, 'commit'))
    }),

    route('POST', `${base}/commit`, async (request) => {
        const { user, body } = await member(request, 'editor')

        return commitRepository(request.params.id, user, {
            head: typeof body.head === 'string' ? body.head : null,
            files: fileChanges(body.files),
            message: stringField(body, 'message', MAX_MESSAGE_LENGTH),
            mergeParent: typeof body.mergeParent === 'string' ? body.mergeParent : null,
        })
    }),

    route('POST', `${base}/push`, async (request) => {
        const { body } = await member(request, 'editor')

        return pushRepository(request.params.id, authField(body))
    }),

    route('POST', `${base}/branch`, async (request) => {
        const { body } = await member(request, 'editor')

        return switchBranch(request.params.id, branchName(body.name), body.create === true)
    }),

    route('POST', `${base}/merge`, async (request) => {
        const { body } = await member(request, 'editor')

        return mergeSource(request.params.id, branchName(body.branch))
    }),
]
