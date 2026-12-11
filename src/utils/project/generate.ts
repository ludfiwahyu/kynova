import { newKeyValue } from '@/constants'
import { syncPathVariables } from '@/utils/request/url'
import type { ScannedField, ScannedRoute } from '#shared/scan.ts'
import type { Body, KeyValue } from '#shared/types.ts'

const WITH_BODY = new Set(['POST', 'PUT', 'PATCH'])
const JSON_INDENT = '  '
const BASE_URL = '{{baseUrl}}'

const FORMAT_EXAMPLE: Record<string, string> = {
    email: 'user@example.com',
    uuid: '00000000-0000-0000-0000-000000000000',
    url: 'https://example.com',
    date: '2024-01-01',
}

/** The parts of a request a fetch writes; everything else stays as people made it. */
export interface GeneratedRequest {
    method: string
    url: string
    pathVariables: KeyValue[]
    body: Body
    description: string
}

/** `GET /users/:` for `GET /users/:id`: the same route whatever its variables are called. */
export const routeKey = (method: string, path: string) =>
    `${method.toUpperCase()} ${path.replace(/:[A-Za-z_][\w-]*/g, ':')}`

/** The path of a request whose address starts with `{{baseUrl}}`, without the query. */
export function requestPath(url: string): string | null {
    return url.startsWith(BASE_URL) ? url.slice(BASE_URL.length).split('?')[0] || '/' : null
}

function lengthRule(field: ScannedField): string | null {
    const unit = field.type === 'array' ? 'items' : 'characters'
    const { minLength: min, maxLength: max } = field

    if (min !== undefined && max !== undefined) {
        return min === max ? `exactly ${min} ${unit}` : `${min} to ${max} ${unit}`
    }

    if (min !== undefined) {
        return `at least ${min} ${min === 1 && unit === 'characters' ? 'character' : unit}`
    }

    return max === undefined ? null : `at most ${max} ${unit}`
}

function valueRule(field: ScannedField): string | null {
    const { min, max } = field

    if (min !== undefined && max !== undefined) {
        return `from ${min} to ${max}`
    }

    if (min !== undefined) {
        return `at least ${min}`
    }

    return max === undefined ? null : `at most ${max}`
}

/** `required, string, 3 to 20 characters, email`. */
export function fieldRules(field: ScannedField): string[] {
    return [
        field.required ? 'required' : 'optional',
        field.type,
        lengthRule(field),
        valueRule(field),
        field.format ?? null,
        field.enum ? `one of ${field.enum.join(', ')}` : null,
        field.pattern ? `matches ${field.pattern}` : null,
    ].filter((rule): rule is string => rule !== null)
}

function exampleValue(field: ScannedField): unknown {
    switch (field.type) {
        case 'string':
            return field.enum?.[0] ?? FORMAT_EXAMPLE[field.format ?? ''] ?? ''

        case 'number':
        case 'integer':
            return field.min ?? 0

        case 'boolean':
            return false

        case 'array':
            return field.fields ? [exampleObject(field.fields)] : []

        case 'object':
            return field.fields ? exampleObject(field.fields) : {}

        default:
            return null
    }
}

function exampleObject(fields: ScannedField[]): Record<string, unknown> {
    return Object.fromEntries(fields.map((field) => [field.name, exampleValue(field)]))
}

/** The lines of an object's fields, each after a `//` line with its rules when asked. */
function objectLines(fields: ScannedField[], depth: number, withComments: boolean): string[] {
    const pad = JSON_INDENT.repeat(depth + 1)
    const lines = ['{']

    fields.forEach((field, index) => {
        const comma = index < fields.length - 1 ? ',' : ''
        const value = valueLines(field, depth + 1, withComments)

        if (withComments) {
            lines.push(`${pad}// ${fieldRules(field).join(', ')}`)
        }

        lines.push(`${pad}${JSON.stringify(field.name)}: ${value[0]}`, ...value.slice(1))
        lines[lines.length - 1] += comma
    })

    lines.push(`${JSON_INDENT.repeat(depth)}}`)

    return fields.length === 0 ? ['{}'] : lines
}

function valueLines(field: ScannedField, depth: number, withComments: boolean): string[] {
    if (field.type === 'object' && field.fields?.length) {
        return objectLines(field.fields, depth, withComments)
    }

    if (field.type === 'array' && field.fields?.length) {
        const inner = objectLines(field.fields, depth + 1, withComments)
        const pad = JSON_INDENT.repeat(depth + 1)

        return ['[', `${pad}${inner[0]}`, ...inner.slice(1), `${JSON_INDENT.repeat(depth)}]`]
    }

    return [JSON.stringify(exampleValue(field))]
}

/** A JSON body with an example value per field, and its rules as `//` lines when asked. */
export function exampleBody(fields: ScannedField[] | undefined, withComments: boolean): string {
    return fields?.length ? objectLines(fields, 0, withComments).join('\n') : '{}'
}

function flatten(fields: ScannedField[], prefix: string): [string, ScannedField][] {
    return fields.flatMap((field): [string, ScannedField][] => {
        const name = `${prefix}${field.name}${field.type === 'array' && field.fields ? '[]' : ''}`

        return [[name, field], ...(field.fields ? flatten(field.fields, `${name}.`) : [])]
    })
}

/** Where the route was found and, when known, a table of its body's fields. */
export function routeDescription(route: ScannedRoute): string {
    const found = `Found in \`${route.file}:${route.line}\` (${route.framework}).`

    if (!route.body?.length) {
        return found
    }

    const rows = flatten(route.body, '').map(([name, field]) => {
        const [required, type, ...rules] = fieldRules(field)

        return `| \`${name}\` | ${type} | ${required === 'required' ? 'yes' : 'no'} | ${rules.join(', ').replace(/\|/g, '\\|')} |`
    })

    return [
        found,
        '',
        '| Field | Type | Required | Rules |',
        '| --- | --- | --- | --- |',
        ...rows,
    ].join('\n')
}

export function generatedRequest(route: ScannedRoute, withComments: boolean): GeneratedRequest {
    const url = `${BASE_URL}${route.path}`

    return {
        method: route.method,
        url,
        pathVariables: syncPathVariables(url, undefined),
        body: WITH_BODY.has(route.method)
            ? {
                  type: 'raw',
                  language: 'json',
                  text: exampleBody(route.body, withComments),
              }
            : { type: 'none' },
        description: routeDescription(route),
    }
}

export const baseUrlVariable = (value: string) => newKeyValue('baseUrl', value)
