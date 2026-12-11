import type { FieldType, ScannedField } from '#shared/scan.ts'

import { MAX_FIELD_DEPTH, newField, numberIn, setBound } from './fields.ts'
import { closeOf } from './text.ts'
import type { SourceFile } from './types.ts'

const STRUCT = /\btype\s+(\w+)\s+struct\s*\{/g
const FIELD_LINE = /^\s*(\w+)(?:\s+([[\]*\w.{}]+))?\s*(`[^`]*`)?\s*$/
const BIND =
    /\b(?:ShouldBind(?:JSON|With|BodyWith)?|BindJSON|Bind|BodyParser|Decode)\s*\(\s*&?(\w+)/

export interface GoTypes {
    structs: Map<string, string>
    functions: Map<string, string>
}

export function collectGoTypes(files: SourceFile[]): GoTypes {
    const found: GoTypes = {
        structs: new Map(),
        functions: new Map(),
    }

    for (const { text } of files) {
        for (const match of text.matchAll(STRUCT)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open, '"`')

            if (end !== -1) {
                found.structs.set(match[1], text.slice(open + 1, end - 1))
            }
        }

        for (const match of text.matchAll(/\bfunc\s*(?:\([^)]*\)\s*)?(\w+)\s*\(/g)) {
            const open = text.indexOf('{', match.index)
            const end = open === -1 ? -1 : closeOf(text, open, '"`')

            if (end !== -1 && !found.functions.has(match[1])) {
                found.functions.set(match[1], text.slice(match.index, end))
            }
        }
    }

    return found
}

const tagValue = (tag: string, key: string) =>
    tag.match(new RegExp(String.raw`\b${key}:"([^"]*)"`))?.[1]

function goType(
    found: GoTypes,
    type: string,
    depth: number,
): Pick<ScannedField, 'type' | 'fields' | 'format'> {
    const bare = type.replace(/^\*/, '')

    if (bare.startsWith('[]')) {
        return {
            type: 'array',
            fields: goType(found, bare.slice(2), depth).fields,
        }
    }

    if (bare === 'string') {
        return { type: 'string' }
    }

    if (/^u?int(?:8|16|32|64)?$/.test(bare)) {
        return { type: 'integer' }
    }

    if (/^float(?:32|64)$/.test(bare)) {
        return { type: 'number' }
    }

    if (bare === 'bool') {
        return { type: 'boolean' }
    }

    if (bare === 'time.Time') {
        return {
            type: 'string',
            format: 'date',
        }
    }

    if (bare.startsWith('map[')) {
        return { type: 'object' }
    }

    const fields = structFields(found, bare.split('.').pop()!, depth + 1)

    return fields
        ? {
              type: 'object',
              fields,
          }
        : { type: 'unknown' as FieldType }
}

function applyRules(field: ScannedField, rules: string): void {
    for (const rule of rules.split(',')) {
        const [name, value] = rule.split('=')

        switch (name.trim()) {
            case 'required':
                field.required = true
                break

            case 'min':
            case 'gte':
                setBound(field, 'min', numberIn(value))
                break

            case 'max':
            case 'lte':
                setBound(field, 'max', numberIn(value))
                break

            case 'len':
                setBound(field, 'min', numberIn(value))
                setBound(field, 'max', numberIn(value))
                break

            case 'email':
            case 'url':
                field.format = name
                break

            case 'uri':
                field.format = 'url'
                break

            case 'uuid':
            case 'uuid4':
                field.format = 'uuid'
                break

            case 'oneof':
                field.enum = value?.split(' ').filter(Boolean)
                break
        }
    }
}

/** Fields of a struct, embedded structs included, named by their `json` tag. */
export function structFields(found: GoTypes, name: string, depth = 0): ScannedField[] | undefined {
    const body = found.structs.get(name)

    if (body === undefined || depth > MAX_FIELD_DEPTH) {
        return undefined
    }

    return body.split('\n').flatMap((line): ScannedField[] => {
        const match = line.match(FIELD_LINE)

        if (!match) {
            return []
        }

        const [, first, type, tag = ''] = match

        if (!type) {
            return structFields(found, first, depth + 1) ?? []
        }

        const json = tagValue(tag, 'json')?.split(',')[0]

        if (json === '-' || !/^[A-Z]/.test(first)) {
            return []
        }

        const field: ScannedField = {
            ...newField(json || first, 'unknown', false),
            ...goType(found, type, depth),
        }

        applyRules(
            field,
            [tagValue(tag, 'binding'), tagValue(tag, 'validate')].filter(Boolean).join(','),
        )

        return [field]
    })
}

/** The struct a handler binds the body to: `c.ShouldBindJSON(&req)` with `var req CreateUser`. */
export function handlerBody(found: GoTypes, handler: string): ScannedField[] | undefined {
    const name = handler.trim().match(/(\w+)\s*$/)?.[1]
    const inline = handler.trim().startsWith('func') ? handler : undefined
    const body = inline ?? (name ? found.functions.get(name) : undefined)
    const variable = body?.match(BIND)?.[1]

    if (!body || !variable) {
        return undefined
    }

    const type = body.match(
        new RegExp(
            String.raw`\bvar\s+${variable}\s+\*?([\w.]+)|\b${variable}\s*:?=\s*&?([\w.]+)\s*\{|\b${variable}\s*:?=\s*new\(\s*([\w.]+)\s*\)`,
        ),
    )
    const struct = (type?.[1] ?? type?.[2] ?? type?.[3])?.split('.').pop()

    return struct ? structFields(found, struct) : undefined
}
