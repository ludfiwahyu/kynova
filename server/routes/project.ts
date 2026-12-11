import { config } from '#server/config.ts'
import { HttpError, readJson, route, stringField } from '#server/http/router.ts'
import { requireUser } from '#server/services/auth.ts'
import { loadProjectLinks } from '#server/services/docs.ts'
import {
    linkedFiles,
    linkProject,
    scanLinked,
    unlinkProject,
    updateLink,
    writeLinkedFiles,
} from '#server/services/project/links.ts'
import { scanProject } from '#server/services/scan/index.ts'
import { requireRole } from '#server/services/workspaces.ts'
import { STATUS } from '#shared/http.ts'
import type { ProjectFileChanges, ProjectOptions } from '#shared/project.ts'
import type { ScannedRoute } from '#shared/scan.ts'

const MAX_PATH_LENGTH = 1000

type Request = Parameters<Parameters<typeof route>[2]>[0]

/** An editor of the workspace, on a server that may read its own disk. */
async function editor({ req, params }: Request): Promise<Record<string, unknown>> {
    const user = await requireUser(req)

    await requireRole(params.id, user.id, 'editor')

    if (!config.allowProjectScan) {
        throw new HttpError(
            STATUS.forbidden,
            "Reading a project folder reads this server's disk, so it is on only when Kynova runs on your own computer. Set ALLOW_PROJECT_SCAN=1 to allow it here.",
        )
    }

    return req.method === 'GET' || req.method === 'DELETE' ? {} : readJson(req)
}

function optionsOf(value: unknown): ProjectOptions {
    const options = (value ?? {}) as Partial<ProjectOptions>

    return {
        groupByResource: options.groupByResource !== false,
        ruleComments: options.ruleComments !== false,
    }
}

function scanOf(value: unknown): ScannedRoute[] | null {
    if (value === undefined || value === null) {
        return null
    }

    const isRoute = (route: ScannedRoute) =>
        typeof route?.method === 'string' && typeof route.path === 'string'

    if (!Array.isArray(value) || !value.every(isRoute)) {
        throw new HttpError(STATUS.badRequest, '"lastScan" must be a list of routes.')
    }

    return value
}

function textMap(value: unknown, allowNull: boolean): Record<string, string | null> {
    const isText = (text: unknown) => typeof text === 'string' || (allowNull && text === null)

    if (typeof value !== 'object' || value === null || !Object.values(value).every(isText)) {
        throw new HttpError(STATUS.badRequest, 'Files must map paths to text.')
    }

    return value as Record<string, string | null>
}

export const projectRoutes = [
    /** Lists the endpoints in a folder before it is linked. */
    route('POST', '/api/workspaces/:id/scan', async (request) => {
        const body = await editor(request)

        return scanProject(stringField(body, 'path', MAX_PATH_LENGTH))
    }),

    route('GET', '/api/workspaces/:id/projects', async (request) => {
        await editor(request)

        return loadProjectLinks(request.params.id)
    }),

    route('POST', '/api/workspaces/:id/projects', async (request) => {
        const body = await editor(request)

        return linkProject(request.params.id, {
            folder: stringField(body, 'folder', MAX_PATH_LENGTH),
            collectionId: stringField(body, 'collectionId'),
            options: optionsOf(body.options),
            lastScan: scanOf(body.lastScan),
        })
    }),

    route('PATCH', '/api/workspaces/:id/projects/:link', async (request) => {
        const body = await editor(request)

        return updateLink(request.params.id, request.params.link, {
            ...(body.options !== undefined && { options: optionsOf(body.options) }),
            ...(body.lastScan !== undefined && { lastScan: scanOf(body.lastScan) ?? [] }),
        })
    }),

    route('DELETE', '/api/workspaces/:id/projects/:link', async (request) => {
        await editor(request)
        await unlinkProject(request.params.id, request.params.link)
    }),

    route('POST', '/api/workspaces/:id/projects/:link/scan', async (request) => {
        await editor(request)

        return scanLinked(request.params.id, request.params.link)
    }),

    route('GET', '/api/workspaces/:id/projects/:link/files', async (request) => {
        await editor(request)

        return linkedFiles(request.params.id, request.params.link)
    }),

    route('POST', '/api/workspaces/:id/projects/:link/files', async (request) => {
        const body = await editor(request)

        return writeLinkedFiles(
            request.params.id,
            request.params.link,
            textMap(body.changes, true) as ProjectFileChanges,
            textMap(body.base, false) as Record<string, string>,
        )
    }),
]
