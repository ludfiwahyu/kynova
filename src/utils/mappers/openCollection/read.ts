import { parse } from 'yaml'

import { newId } from '@/utils/common/id'
import type { ImportedFile } from '@/utils/mappers/environmentFormat'
import { readAuth } from '@/utils/mappers/openCollection/auth'
import { SECRET_TYPE } from '@/utils/repository/secrets'
import { MAX_NAME_LENGTH } from '#shared/limits.ts'
import { isHttpMethod } from '#shared/methods.ts'
import type {
    Auth,
    Body,
    CollectionItem,
    HttpRequest,
    Item,
    KeyValue,
    RawLanguage,
    Scripts,
} from '#shared/types.ts'

type Json = Record<string, any>

const RAW_BODY_TYPES: Record<string, RawLanguage> = {
    json: 'json',
    text: 'text',
    xml: 'xml',
    sparql: 'text',
}

/** What a collection or folder passes down to the requests inside it. */
interface Inherited {
    auth: Auth
    headers: KeyValue[]
}

const list = (value: unknown): Json[] =>
    Array.isArray(value) ? value.filter((row) => row && typeof row === 'object') : []

const nameOf = (value: unknown, fallback: string): string =>
    String(value || fallback).slice(0, MAX_NAME_LENGTH)

function readText(value: unknown): string | undefined {
    if (typeof value === 'string') {
        return value || undefined
    }

    const content = (value as Json | undefined)?.content

    return typeof content === 'string' && content ? content : undefined
}

/** A variable's value is text, or `{ type, data }` for the typed ones. */
function readValue(value: unknown): string {
    const data = value && typeof value === 'object' ? (value as Json).data : value

    if (data === undefined || data === null) {
        return ''
    }

    return typeof data === 'object' ? JSON.stringify(data) : String(data)
}

function readRows(rows: unknown): KeyValue[] {
    return list(rows).map((row) => {
        const read: KeyValue = {
            id: newId(),
            key: String(row.name ?? ''),
            value: readValue(row.value),
            enabled: row.disabled !== true && row.enabled !== false,
        }
        const description = readText(row.description)

        if (description) {
            read.description = description
        }

        if (row.secret === true) {
            read.type = SECRET_TYPE
        }

        return read
    })
}

function readScripts(scripts: unknown): Scripts | undefined {
    const codeOf = (...types: string[]) =>
        list(scripts)
            .filter((script) => types.includes(script.type) && script.code)
            .map((script) => String(script.code))
            .join('\n')
    const preRequest = codeOf('before-request')
    const test = codeOf('after-response', 'tests')

    if (!preRequest && !test) {
        return undefined
    }

    return {
        ...(preRequest && { preRequest }),
        ...(test && { test }),
    }
}

function readExtras(docs: unknown, scripts: unknown): Pick<Item, 'description' | 'scripts'> {
    const description = readText(docs)
    const read = readScripts(scripts)

    return {
        ...(description && { description }),
        ...(read && { scripts: read }),
    }
}

function inherit(defaults: Json | undefined, parent: Inherited): Inherited {
    const own = defaults?.auth
    const headers = readRows(defaults?.headers)
    const names = new Set(headers.map(({ key }) => key.toLowerCase()))

    return {
        auth: own && own !== 'inherit' ? readAuth(own) : parent.auth,
        headers: [...parent.headers.filter(({ key }) => !names.has(key.toLowerCase())), ...headers],
    }
}

/** A request can hold several body variants; the selected one is used. */
function readBody(body: unknown): Body {
    let chosen = body as Json | undefined

    if (Array.isArray(body)) {
        chosen = (list(body).find((variant) => variant.selected) ?? list(body)[0])?.body
    }

    if (chosen?.type === 'form-urlencoded') {
        return {
            type: 'urlencoded',
            fields: readRows(chosen.data),
        }
    }

    const language = RAW_BODY_TYPES[chosen?.type]

    if (!language) {
        return { type: 'none' }
    }

    return {
        type: 'raw',
        language,
        text: String(chosen!.data ?? ''),
    }
}

function readRequest(http: Json, parent: Inherited): HttpRequest {
    const method = String(http.method ?? 'GET').toUpperCase()
    const [url, ...query] = String(http.url ?? '').split('?')
    const params = list(http.params)
    let queryRows = readRows(params.filter((param) => param.type !== 'path'))

    // A hand-written file may keep the query only in the address.
    if (queryRows.length === 0) {
        queryRows = readRows(
            query
                .join('?')
                .split('&')
                .filter(Boolean)
                .map((part) => {
                    const [name, ...value] = part.split('=')

                    return {
                        name,
                        value: value.join('='),
                    }
                }),
        )
    }

    // A request takes the defaults above it, as the other app does when it sends.
    const headers = readRows(http.headers)
    const names = new Set(headers.map(({ key }) => key.toLowerCase()))
    const inherited = parent.headers
        .filter(({ key }) => !names.has(key.toLowerCase()))
        .map((row) => ({
            ...row,
            id: newId(),
        }))

    return {
        method: isHttpMethod(method) ? method : 'GET',
        url,
        params: queryRows,
        pathVariables: readRows(params.filter((param) => param.type === 'path')),
        headers: [...inherited, ...headers],
        auth: http.auth === 'inherit' ? parent.auth : readAuth(http.auth),
        body: readBody(http.body),
    }
}

const sequence = (node: Json): number => node.info?.seq ?? Number.MAX_SAFE_INTEGER

/** Folders and HTTP requests; other request types have no place here and are left out. */
function readNodes(nodes: unknown, parentId: string, parent: Inherited): Item[] {
    return list(nodes)
        .sort((a, b) => sequence(a) - sequence(b))
        .flatMap((node, order): Item[] => {
            const base = {
                id: newId(),
                parentId,
                order,
            }

            if (node.info?.type === 'folder') {
                const folder: Item = {
                    ...base,
                    kind: 'folder',
                    name: nameOf(node.info.name, 'Untitled Folder'),
                    ...readExtras(node.docs, node.request?.scripts),
                }

                return [folder, ...readNodes(node.items, base.id, inherit(node.request, parent))]
            }

            if (!node.http) {
                return []
            }

            return [
                {
                    ...base,
                    kind: 'http',
                    name: nameOf(node.info?.name, 'Untitled Request'),
                    request: readRequest(node.http, parent),
                    ...readExtras(node.docs ?? node.info?.description, node.runtime?.scripts),
                },
            ]
        })
}

function readEnvironment(environment: Json): ImportedFile {
    return {
        kind: 'environment',
        environment: {
            id: newId(),
            name: nameOf(environment.name, 'Untitled Environment'),
            variables: readRows(environment.variables),
        },
    }
}

/** The collection of a bundled OpenCollection document, then the environments it carries. */
export function readDocument(document: Json, order: number): ImportedFile[] {
    const collection: CollectionItem = {
        id: newId(),
        kind: 'collection',
        parentId: null,
        name: nameOf(document.info?.name, 'Untitled Collection'),
        order,
        ...readExtras(document.docs, document.request?.scripts),
    }
    const variables = readRows(document.request?.variables)

    if (variables.length > 0) {
        collection.variables = variables
    }

    const defaults = inherit(document.request, {
        auth: { type: 'none' },
        headers: [],
    })

    return [
        {
            kind: 'collection',
            items: [collection, ...readNodes(document.items, collection.id, defaults)],
        },
        ...list(document.config?.environments).map(readEnvironment),
    ]
}

export function parseYaml(text: string): Json {
    try {
        const data = parse(text)

        if (data && typeof data === 'object') {
            return data
        }
    } catch (error) {
        throw new Error('This file is not valid YAML.', { cause: error })
    }

    throw new Error('This file is not valid YAML.')
}

/** A single `.yml` file: a collection, or one environment. */
export function readYaml(text: string, order: number): ImportedFile[] {
    const data = parseYaml(text)

    if (data.opencollection) {
        return readDocument(data, order)
    }

    if (typeof data.name === 'string' && Array.isArray(data.variables)) {
        return [readEnvironment(data)]
    }

    throw new Error('This file is neither an OpenCollection collection nor an environment.')
}
