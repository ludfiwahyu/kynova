import type { Auth, Environment, Item, KeyValue } from '#shared/types.ts'

/*
 * What never goes into a repository: values of variables marked secret, and passwords and
 * tokens typed straight into an auth tab. A `{{variable}}` is only a name, so it stays.
 */

export const SECRET_TYPE = 'secret'

const SECRET_AUTH_KEY = /secret|password|token|privatekey|accesskey|sessiontoken|authkey|^value$/i

const isReference = (value: string) => value.includes('{{')

const blankRows = (rows: KeyValue[]) =>
    rows.map((row) =>
        row.type === SECRET_TYPE
            ? {
                  ...row,
                  value: '',
              }
            : row,
    )

/** Fills blanked secret rows back in from the rows this workspace already has. */
function keepRows(rows: KeyValue[], local: KeyValue[]): KeyValue[] {
    return rows.map((row) => {
        const mine = local.find((other) => other.key === row.key)

        return row.type === SECRET_TYPE && !row.value && mine
            ? {
                  ...row,
                  value: mine.value,
              }
            : row
    })
}

/** The fields of an auth setting that hold secrets, with where their values live. */
function authValues(auth: Auth): Record<string, unknown> {
    return ('values' in auth ? auth.values : auth) as unknown as Record<string, unknown>
}

function mapAuth(auth: Auth, change: (key: string, value: string) => string): Auth {
    const entries = Object.entries(authValues(auth)).map(([key, value]) => [
        key,
        typeof value === 'string' && SECRET_AUTH_KEY.test(key) ? change(key, value) : value,
    ])
    const values = Object.fromEntries(entries)

    return (
        'values' in auth
            ? {
                  ...auth,
                  values,
              }
            : values
    ) as Auth
}

export function withoutSecrets(item: Item): Item {
    if (item.kind === 'collection' && item.variables) {
        return {
            ...item,
            variables: blankRows(item.variables),
        }
    }

    if (item.kind !== 'http') {
        return item
    }

    return {
        ...item,
        request: {
            ...item.request,
            auth: mapAuth(item.request.auth, (_, value) => (isReference(value) ? value : '')),
        },
    }
}

/** `incoming` from a repository, with the secrets `local` already has. */
export function keepSecrets(incoming: Item, local: Item | undefined): Item {
    if (incoming.kind === 'collection' && local?.kind === 'collection' && incoming.variables) {
        return {
            ...incoming,
            variables: keepRows(incoming.variables, local.variables ?? []),
        }
    }

    if (incoming.kind !== 'http' || local?.kind !== 'http') {
        return incoming
    }

    if (incoming.request.auth.type !== local.request.auth.type) {
        return incoming
    }

    const mine = authValues(local.request.auth)

    return {
        ...incoming,
        request: {
            ...incoming.request,
            auth: mapAuth(incoming.request.auth, (key, value) =>
                value ? value : String(mine[key] ?? ''),
            ),
        },
    }
}

export function environmentWithoutSecrets(environment: Environment): Environment {
    return {
        ...environment,
        variables: blankRows(environment.variables),
    }
}

export function keepEnvironmentSecrets(
    incoming: Environment,
    local: Environment | undefined,
): Environment {
    return {
        ...incoming,
        variables: keepRows(incoming.variables, local?.variables ?? []),
    }
}
