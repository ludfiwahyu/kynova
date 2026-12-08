import type { ImportedFile } from '@/utils/mappers/environmentFormat'
import { readDocument } from '@/utils/mappers/openCollection/read'

/** Older single-file JSON exports, turned into the OpenCollection shape and read as one. */

type Json = Record<string, any>

const ENVIRONMENTS_TYPE = 'bruno-environment'

const BODY_MODES: Record<string, string> = {
    json: 'json',
    text: 'text',
    xml: 'xml',
    sparql: 'sparql',
}

function toAuth(auth: Json | undefined): Json | string | undefined {
    const mode: string | undefined = auth?.mode

    if (!mode || mode === 'none') {
        return undefined
    }

    if (mode === 'inherit') {
        return 'inherit'
    }

    if (mode === 'akamai-edgegrid') {
        return {
            ...auth!.akamaiEdgegrid,
            type: mode,
        }
    }

    const fields: Json = auth![mode] ?? {}

    if (mode === 'apikey') {
        return {
            ...fields,
            type: mode,
            placement: fields.placement === 'queryparams' ? 'query' : 'header',
        }
    }

    if (mode !== 'oauth2') {
        return {
            ...fields,
            type: mode,
        }
    }

    return {
        type: mode,
        flow:
            fields.grantType === 'password'
                ? 'resource_owner_password_credentials'
                : fields.grantType,
        authorizationUrl: fields.authorizationUrl,
        accessTokenUrl: fields.accessTokenUrl,
        refreshTokenUrl: fields.refreshTokenUrl,
        callbackUrl: fields.callbackUrl,
        credentials: {
            clientId: fields.clientId,
            clientSecret: fields.clientSecret,
            placement: fields.credentialsPlacement,
        },
        resourceOwner: {
            username: fields.username,
            password: fields.password,
        },
        scope: fields.scope,
        state: fields.state,
        pkce: fields.pkce ? { method: 'S256' } : undefined,
        tokenConfig: {
            placement:
                fields.tokenPlacement === 'query'
                    ? { query: fields.tokenQueryKey }
                    : { header: fields.tokenHeaderPrefix },
        },
    }
}

function toBody(body: Json | undefined): Json | undefined {
    if (body?.mode === 'formUrlEncoded') {
        return {
            type: 'form-urlencoded',
            data: body.formUrlEncoded,
        }
    }

    const type = BODY_MODES[body?.mode]

    if (!type) {
        return undefined
    }

    return {
        type,
        data: body![body!.mode],
    }
}

function toScripts(request: Json | undefined): Json[] {
    return [
        {
            type: 'before-request',
            code: request?.script?.req,
        },
        {
            type: 'after-response',
            code: request?.script?.res,
        },
        {
            type: 'tests',
            code: request?.tests,
        },
    ].filter((script) => script.code)
}

function toDefaults(root: Json | undefined): Json {
    return {
        headers: root?.request?.headers,
        auth: toAuth(root?.request?.auth),
        variables: root?.request?.vars?.req,
        scripts: toScripts(root?.request),
    }
}

function toNode(item: Json): Json {
    const info = {
        name: item.name,
        seq: item.seq,
    }

    if (item.type === 'folder') {
        return {
            info: {
                ...info,
                type: 'folder',
            },
            request: toDefaults(item.root),
            docs: item.root?.docs,
            items: (item.items ?? []).map(toNode),
        }
    }

    // GraphQL, gRPC and WebSocket items carry no `http` part, so they are left out.
    if (item.type !== 'http' && item.type !== 'http-request') {
        return { info }
    }

    const request: Json = item.request ?? {}

    return {
        info,
        http: {
            method: request.method,
            url: request.url,
            headers: request.headers,
            params: request.params,
            body: toBody(request.body),
            auth: toAuth(request.auth),
        },
        runtime: { scripts: toScripts(request) },
        docs: request.docs,
    }
}

const isEnvironment = (data: Json): boolean =>
    typeof data?.name === 'string' &&
    Array.isArray(data.variables) &&
    data.variables.every((variable: Json) => typeof variable?.name === 'string')

/** Reads a JSON export of a collection or of environments; `null` when `data` is neither. */
export function readBrunoJson(data: Json, order: number): ImportedFile[] | null {
    if (typeof data?.name === 'string' && Array.isArray(data.items) && data.version) {
        return readDocument(
            {
                info: { name: data.name },
                items: data.items.map(toNode),
                request: toDefaults(data.root),
                docs: data.root?.docs,
                config: { environments: data.environments },
            },
            order,
        )
    }

    let environments: Json[] | undefined

    if (data?.info?.type === ENVIRONMENTS_TYPE) {
        environments = data.environments
    } else if (isEnvironment(data) && data.variables.length > 0) {
        environments = [data]
    }

    if (!environments) {
        return null
    }

    // An empty collection document, to read its environments only.
    return readDocument({ config: { environments } }, order).slice(1)
}
