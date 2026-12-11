import type { FieldType, ScannedField } from '#shared/scan.ts'

import { MAX_FIELD_DEPTH, newField, numberIn, splitTopLevel, stringsIn } from './fields.ts'
import { closeOf } from './text.ts'
import type { SourceFile } from './types.ts'

const STRUCT = /\bstruct\s+(\w+)\s*(?:<[^>{]*>)?\s*\{/g
const ENUM = /\benum\s+(\w+)\s*\{([^}]*)\}/g
const FIELD = /^((?:#\[[\s\S]*?\]\s*)*)(?:pub(?:\([^)]*\))?\s+)?(\w+)\s*:\s*([\s\S]+)$/
const BODY_TYPE = /\b(?:Json|Form)\s*<\s*([\w:]+)\s*>/

export interface RustTypes {
    structs: Map<string, string>
    enums: Map<string, string[]>
    /** Parameter lists of functions, by name. */
    parameters: Map<string, string>
}

export function collectRustTypes(files: SourceFile[]): RustTypes {
    const found: RustTypes = {
        structs: new Map(),
        enums: new Map(),
        parameters: new Map(),
    }

    for (const { text } of files) {
        for (const match of text.matchAll(STRUCT)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open, '"')

            if (end !== -1) {
                found.structs.set(match[1], text.slice(open + 1, end - 1))
            }
        }

        for (const match of text.matchAll(ENUM)) {
            found.enums.set(
                match[1],
                splitTopLevel(match[2])
                    .map((entry) => entry.replace(/#\[[^\]]*\]/g, '').match(/^\s*(\w+)\s*$/)?.[1])
                    .filter((name): name is string => Boolean(name)),
            )
        }

        for (const match of text.matchAll(/\bfn\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open, '"')

            if (end !== -1 && !found.parameters.has(match[1])) {
                found.parameters.set(match[1], text.slice(open + 1, end - 1))
            }
        }
    }

    return found
}

function rustType(
    found: RustTypes,
    type: string,
    depth: number,
): Pick<ScannedField, 'type' | 'fields' | 'format' | 'enum'> & { isOptional?: boolean } {
    const bare = type.trim().replace(/^&(?:'\w+\s+)?/, '')
    const wrapped = bare.match(/^(Option|Vec|Box)\s*<\s*(.+)\s*>$/)

    if (wrapped?.[1] === 'Option') {
        return {
            ...rustType(found, wrapped[2], depth),
            isOptional: true,
        }
    }

    if (wrapped?.[1] === 'Vec') {
        return {
            type: 'array',
            fields: rustType(found, wrapped[2], depth).fields,
        }
    }

    if (wrapped?.[1] === 'Box') {
        return rustType(found, wrapped[2], depth)
    }

    const last = bare.split('::').pop()!
    const simple: Record<string, FieldType> = {
        String: 'string',
        str: 'string',
        char: 'string',
        bool: 'boolean',
        f32: 'number',
        f64: 'number',
    }

    if (simple[last]) {
        return { type: simple[last] }
    }

    if (/^[iu](?:8|16|32|64|128|size)$/.test(last)) {
        return { type: 'integer' }
    }

    if (last === 'Uuid') {
        return {
            type: 'string',
            format: 'uuid',
        }
    }

    if (/^(?:NaiveDate|NaiveDateTime|DateTime)/.test(last)) {
        return {
            type: 'string',
            format: 'date',
        }
    }

    if (found.enums.has(last)) {
        return {
            type: 'string',
            enum: found.enums.get(last),
        }
    }

    if (/^(?:HashMap|BTreeMap|Value)/.test(last)) {
        return { type: 'object' }
    }

    const fields = structFields(found, last, depth + 1)

    return fields
        ? {
              type: 'object',
              fields,
          }
        : { type: 'unknown' }
}

/** `#[validate(length(min = 1, max = 20), email)]` and `#[serde(rename = "x", default)]`. */
function applyAttributes(field: ScannedField, attributes: string): void {
    const validate = attributes.match(/#\[\s*validate\s*\(([\s\S]*?)\)\s*\]/g)?.join(' ') ?? ''
    const serde = attributes.match(/#\[\s*serde\s*\(([\s\S]*?)\)\s*\]/g)?.join(' ') ?? ''
    const bounds = (name: string) =>
        validate.match(new RegExp(String.raw`\b${name}\s*\(([^)]*)\)`))?.[1]
    const valueOf = (text: string | undefined, key: string) =>
        numberIn(text?.match(new RegExp(String.raw`\b${key}\s*=\s*(-?[\d.]+)`))?.[1])

    const length = bounds('length')

    if (length) {
        field.minLength = valueOf(length, 'min') ?? valueOf(length, 'equal')
        field.maxLength = valueOf(length, 'max') ?? valueOf(length, 'equal')
    }

    const range = bounds('range')

    if (range) {
        field.min = valueOf(range, 'min')
        field.max = valueOf(range, 'max')
    }

    for (const format of ['email', 'url']) {
        if (new RegExp(String.raw`\b${format}\b`).test(validate)) {
            field.format = format
        }
    }

    if (/\brequired\b/.test(validate)) {
        field.required = true
    }

    const rename = stringsIn(serde.match(/rename\s*=\s*"[^"]*"/)?.[0])[0]

    if (rename) {
        field.name = rename
    }

    if (/\bdefault\b/.test(serde)) {
        field.required = false
    }
}

export function structFields(
    found: RustTypes,
    name: string,
    depth = 0,
): ScannedField[] | undefined {
    const body = found.structs.get(name)

    if (body === undefined || depth > MAX_FIELD_DEPTH) {
        return undefined
    }

    return splitTopLevel(body).flatMap((entry): ScannedField[] => {
        const match = entry.match(FIELD)

        if (!match) {
            return []
        }

        const { isOptional, ...type } = rustType(found, match[3], depth)
        const field: ScannedField = {
            ...newField(match[2], 'unknown', !isOptional),
            ...type,
        }

        applyAttributes(field, match[1])

        return [field]
    })
}

/** The body struct of a handler function: `Json(body): Json<CreateUser>`. */
export function handlerBody(found: RustTypes, handler: string | null): ScannedField[] | undefined {
    const parameters = handler ? found.parameters.get(handler) : undefined
    const type = parameters?.match(BODY_TYPE)?.[1].split('::').pop()

    return type ? structFields(found, type) : undefined
}
