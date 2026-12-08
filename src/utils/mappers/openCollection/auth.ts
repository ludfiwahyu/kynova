import { flagValue, isSignedAuthType, textValue } from '#shared/auth.ts'
import type { Auth, AuthValues } from '#shared/types.ts'

type Json = Record<string, any>

/** `[name in the app, name in an OpenCollection file]`, for the types that only rename keys. */
const RENAMED: Record<string, [string, string][]> = {
    digest: [
        ['username', 'username'],
        ['password', 'password'],
    ],
    ntlm: [
        ['username', 'username'],
        ['password', 'password'],
        ['domain', 'domain'],
    ],
    awsv4: [
        ['accessKey', 'accessKeyId'],
        ['secretKey', 'secretAccessKey'],
        ['sessionToken', 'sessionToken'],
        ['service', 'service'],
        ['region', 'region'],
    ],
    oauth1: [
        ['consumerKey', 'consumerKey'],
        ['consumerSecret', 'consumerSecret'],
        ['token', 'accessToken'],
        ['tokenSecret', 'accessTokenSecret'],
        ['callback', 'callbackUrl'],
        ['verifier', 'verifier'],
        ['signatureMethod', 'signatureMethod'],
        ['timestamp', 'timestamp'],
        ['nonce', 'nonce'],
        ['version', 'version'],
        ['realm', 'realm'],
    ],
    edgegrid: [
        ['accessToken', 'accessToken'],
        ['clientToken', 'clientToken'],
        ['clientSecret', 'clientSecret'],
        ['nonce', 'nonce'],
        ['timestamp', 'timestamp'],
        ['headersToSign', 'headersToSign'],
    ],
}

const EDGEGRID_FILE_TYPE = 'akamai-edgegrid'

const GRANT_TO_FLOW: Record<string, string> = {
    authorization_code: 'authorization_code',
    authorization_code_with_pkce: 'authorization_code',
    client_credentials: 'client_credentials',
    password_credentials: 'resource_owner_password_credentials',
    implicit: 'implicit',
}

/** Sets only the values that are there, so a file's missing key stays missing. */
function filled(entries: [string, unknown][]): AuthValues {
    return Object.fromEntries(
        entries.filter(([, value]) => value !== undefined && value !== null && value !== ''),
    ) as AuthValues
}

function readOAuth2(auth: Json): Auth {
    let grant = Object.keys(GRANT_TO_FLOW).find((key) => GRANT_TO_FLOW[key] === auth.flow)

    if (grant === 'authorization_code' && auth.pkce && !auth.pkce.disabled) {
        grant = 'authorization_code_with_pkce'
    }

    const placement: Json = auth.tokenConfig?.placement ?? {}
    const inQuery = 'query' in placement
    const inBody = auth.credentials?.placement === 'body'

    return {
        type: 'oauth2',
        values: filled([
            ['grant_type', grant],
            ['authUrl', auth.authorizationUrl],
            ['accessTokenUrl', auth.accessTokenUrl],
            ['refreshTokenUrl', auth.refreshTokenUrl],
            ['redirect_uri', auth.callbackUrl],
            ['clientId', auth.credentials?.clientId],
            ['clientSecret', auth.credentials?.clientSecret],
            ['username', auth.resourceOwner?.username],
            ['password', auth.resourceOwner?.password],
            ['scope', auth.scope],
            ['state', auth.state],
            ['client_authentication', inBody ? 'body' : 'header'],
            ['addTokenTo', inQuery ? 'queryParams' : 'header'],
            ['headerPrefix', placement.header],
        ]),
    }
}

function writeOAuth2(values: AuthValues): Json | undefined {
    const grant = textValue(values, 'grant_type', 'authorization_code')
    const flow = GRANT_TO_FLOW[grant]

    if (!flow) {
        return undefined
    }

    const text = (key: string) => textValue(values, key)
    const inQuery = text('addTokenTo') === 'queryParams'
    const auth: Json = {
        type: 'oauth2',
        flow,
    }

    if (flow === 'authorization_code' || flow === 'implicit') {
        auth.authorizationUrl = text('authUrl')
        auth.callbackUrl = text('redirect_uri')
    }

    if (flow !== 'implicit') {
        auth.accessTokenUrl = text('accessTokenUrl')
        auth.refreshTokenUrl = text('refreshTokenUrl')
    }

    auth.credentials = { clientId: text('clientId') }

    if (flow !== 'implicit') {
        auth.credentials.clientSecret = text('clientSecret')
        auth.credentials.placement =
            text('client_authentication') === 'body' ? 'body' : 'basic_auth_header'
    }

    if (flow === 'resource_owner_password_credentials') {
        auth.resourceOwner = {
            username: text('username'),
            password: text('password'),
        }
    }

    auth.scope = text('scope')

    if (flow === 'implicit') {
        auth.state = text('state')
    }

    if (grant === 'authorization_code_with_pkce') {
        auth.pkce = { method: 'S256' }
    }

    auth.tokenConfig = {
        id: 'credentials',
        placement: inQuery
            ? { query: 'access_token' }
            : { header: textValue(values, 'headerPrefix', 'Bearer') },
    }

    return auth
}

/** An OpenCollection `auth` object as the app's auth. Types the app does not have become none. */
export function readAuth(auth: Json | undefined): Auth {
    const type = auth?.type === EDGEGRID_FILE_TYPE ? 'edgegrid' : auth?.type
    const text = (key: string) => String(auth?.[key] ?? '')

    if (type === 'bearer') {
        return {
            type,
            token: text('token'),
        }
    }

    if (type === 'basic') {
        return {
            type,
            username: text('username'),
            password: text('password'),
        }
    }

    if (type === 'apikey') {
        return {
            type,
            key: text('key'),
            value: text('value'),
            addTo: auth!.placement === 'query' ? 'query' : 'header',
        }
    }

    if (type === 'oauth2') {
        return readOAuth2(auth!)
    }

    if (!isSignedAuthType(type) || !RENAMED[type]) {
        return { type: 'none' }
    }

    const values = filled(RENAMED[type].map(([own, file]) => [own, auth![file]]))

    if (type === 'oauth1') {
        const privateKey = auth!.privateKey?.value ?? auth!.privateKey

        if (typeof privateKey === 'string' && privateKey) {
            values.privateKey = privateKey
        }

        values.addParamsToHeader = (auth!.placement ?? 'header') === 'header'
        values.includeBodyHash = auth!.includeBodyHash === true
    }

    return {
        type,
        values,
    }
}

/** The app's auth as an OpenCollection `auth` object; absent when the format has no such type. */
export function writeAuth(auth: Auth): Json | undefined {
    switch (auth.type) {
        case 'none':
            return undefined
        case 'bearer':
            return {
                type: 'bearer',
                token: auth.token,
            }
        case 'basic':
            return {
                type: 'basic',
                username: auth.username,
                password: auth.password,
            }
        case 'apikey':
            return {
                type: 'apikey',
                key: auth.key,
                value: auth.value,
                placement: auth.addTo,
            }
        case 'oauth2':
            return writeOAuth2(auth.values)
    }

    const keys = RENAMED[auth.type]

    if (!keys) {
        return undefined
    }

    const written: Json = {
        type: auth.type === 'edgegrid' ? EDGEGRID_FILE_TYPE : auth.type,
    }

    for (const [own, file] of keys) {
        written[file] = textValue(auth.values, own)
    }

    if (auth.type === 'oauth1') {
        written.privateKey = {
            type: 'text',
            value: textValue(auth.values, 'privateKey'),
        }
        written.placement = flagValue(auth.values, 'addParamsToHeader', true) ? 'header' : 'query'
        written.includeBodyHash = flagValue(auth.values, 'includeBodyHash')
    }

    return written
}
