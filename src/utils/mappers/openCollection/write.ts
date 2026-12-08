import { stringify } from 'yaml'

import { childrenOf, type ItemsById } from '@/utils/collections/tree'
import { writeAuth } from '@/utils/mappers/openCollection/auth'
import { SECRET_TYPE } from '@/utils/repository/secrets'
import type {
    Body,
    CollectionItem,
    Environment,
    HttpItem,
    Item,
    KeyValue,
    Scripts,
} from '#shared/types.ts'

type Json = Record<string, any>

const FORMAT_VERSION = '1.0.0'

/** Drops keys with nothing in them. */
function compact(object: Json): Json {
    return Object.fromEntries(
        Object.entries(object).filter(
            ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
        ),
    )
}

function writeRows(rows: KeyValue[], extra: Json = {}): Json[] {
    return rows.map(({ key, value, enabled, description }) => ({
        name: key,
        value,
        ...extra,
        ...(description && { description }),
        ...(!enabled && { disabled: true }),
    }))
}

function writeScripts(scripts: Scripts | undefined): Json[] {
    const written: Json[] = []

    if (scripts?.preRequest?.trim()) {
        written.push({
            type: 'before-request',
            code: scripts.preRequest,
        })
    }

    if (scripts?.test?.trim()) {
        written.push({
            type: 'tests',
            code: scripts.test,
        })
    }

    return written
}

function writeDocs(description: string | undefined): Json | undefined {
    if (!description?.trim()) {
        return undefined
    }

    return {
        content: description,
        type: 'text/markdown',
    }
}

function writeBody(body: Body): Json | undefined {
    if (body.type === 'urlencoded') {
        return {
            type: 'form-urlencoded',
            data: writeRows(body.fields),
        }
    }

    if (body.type !== 'raw') {
        return undefined
    }

    // The format has no HTML or JavaScript body; those go as text.
    const type = body.language === 'json' || body.language === 'xml' ? body.language : 'text'

    return {
        type,
        data: body.text,
    }
}

function writeRequest(item: HttpItem, seq: number): Json {
    const { request } = item
    const query = request.params
        .filter((param) => param.enabled)
        .map(({ key, value }) => `${key}=${value}`)
        .join('&')
    const scripts = writeScripts(item.scripts)

    return compact({
        info: {
            name: item.name,
            type: 'http',
            seq,
        },
        http: compact({
            method: request.method,
            url: query ? `${request.url}?${query}` : request.url,
            headers: writeRows(request.headers),
            params: [
                ...writeRows(request.params, { type: 'query' }),
                ...writeRows(request.pathVariables ?? [], { type: 'path' }),
            ],
            body: writeBody(request.body),
            auth: writeAuth(request.auth),
        }),
        runtime: scripts.length > 0 ? { scripts } : undefined,
        docs: item.description || undefined,
    })
}

function writeFolder(items: ItemsById, folder: Item, seq: number): Json {
    const scripts = writeScripts(folder.scripts)

    return compact({
        info: {
            name: folder.name,
            type: 'folder',
            seq,
        },
        request: scripts.length > 0 ? { scripts } : undefined,
        docs: writeDocs(folder.description),
        items: writeChildren(items, folder.id),
    })
}

/** WebSocket requests are left out, as in the other export format. */
function writeChildren(items: ItemsById, parentId: string): Json[] {
    return childrenOf(items, parentId)
        .filter((item) => item.kind === 'folder' || item.kind === 'http')
        .map((item, index) => {
            if (item.kind === 'http') {
                return writeRequest(item, index + 1)
            }

            return writeFolder(items, item, index + 1)
        })
}

/** A collection as a single-file OpenCollection document (YAML). */
export function writeOpenCollection(items: ItemsById, collectionId: string): string {
    const collection = items[collectionId] as CollectionItem
    const defaults = compact({
        variables: writeRows(collection.variables ?? []),
        scripts: writeScripts(collection.scripts),
    })

    const document = compact({
        opencollection: FORMAT_VERSION,
        info: { name: collection.name },
        items: writeChildren(items, collectionId),
        request: Object.keys(defaults).length > 0 ? defaults : undefined,
        docs: writeDocs(collection.description),
        bundled: true,
    })

    return stringify(document, { lineWidth: 0 })
}

/** An environment as the JSON file the other app imports. Secret values are left out, as it does. */
export function writeBrunoEnvironment(environment: Environment): string {
    const variables = environment.variables
        .filter(({ key }) => key)
        .map(({ key, value, enabled, description, type }) => {
            const secret = type === SECRET_TYPE

            return {
                name: key,
                value: secret ? '' : value,
                type: 'text',
                enabled,
                secret,
                ...(description && { description }),
            }
        })

    return JSON.stringify(
        {
            name: environment.name,
            variables,
        },
        null,
        2,
    )
}
