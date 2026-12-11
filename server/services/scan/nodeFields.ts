import type { FieldType, ScannedField } from '#shared/scan.ts'

import {
    braceStep,
    type Call,
    MAX_FIELD_DEPTH,
    newField,
    numberIn,
    readChain,
    setBound,
    splitTopLevel,
    stringsIn,
} from './fields.ts'
import { closeOf } from './text.ts'
import type { SourceFile } from './types.ts'

const CLASS = /\bclass\s+(\w+)(?:\s+extends\s+([^{]+?))?\s*(?:implements[^{]*)?\{/g
const ENUM = /\benum\s+(\w+)\s*\{([^}]*)\}/g
const SCHEMA = /\b(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?=(?:z|Joi|joi)\s*\.)/g
const PROPERTY =
    /((?:@\w+\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*)*)(?:(?:public|readonly|private|protected|declare)\s+)*(\w+)\s*([?!])?\s*:\s*([^;=\n]+)/g
const DECORATOR = /@(\w+)\s*\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g
const INLINE_SCHEMA = /\b(?:z|Joi|joi)\s*\.\s*object\s*\(/

interface NodeClass {
    body: string
    extends: string | null
}

/** DTO classes, TypeScript enums and Zod or Joi schemas found in a project. */
export interface NodeTypes {
    classes: Map<string, NodeClass>
    enums: Map<string, string[]>
    schemas: Map<string, string>
}

export function collectNodeTypes(files: SourceFile[]): NodeTypes {
    const types: NodeTypes = {
        classes: new Map(),
        enums: new Map(),
        schemas: new Map(),
    }

    for (const { text } of files) {
        for (const match of text.matchAll(CLASS)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open)

            if (end !== -1 && !types.classes.has(match[1])) {
                types.classes.set(match[1], {
                    body: text.slice(open + 1, end - 1),
                    extends: match[2]?.trim() ?? null,
                })
            }
        }

        for (const match of text.matchAll(ENUM)) {
            const values = splitTopLevel(match[2]).map(
                (entry) => stringsIn(entry.split('=')[1])[0] ?? entry.split('=')[0].trim(),
            )

            types.enums.set(match[1], values)
        }

        for (const match of text.matchAll(SCHEMA)) {
            const start = match.index + match[0].length
            const { end } = readChain(text, start)

            types.schemas.set(match[1], text.slice(start, end))
        }
    }

    return types
}

// ===================================================================
//
//   TypeScript classes with class-validator decorators
//
// ===================================================================

function typeFromAnnotation(
    types: NodeTypes,
    annotation: string,
    depth: number,
): Pick<ScannedField, 'type' | 'fields' | 'enum' | 'format'> {
    const text = annotation.trim().replace(/\s*\|\s*(?:null|undefined)\b/g, '')
    const item = text.match(/^(?:Array<(.+)>|(.+)\[\])$/)

    if (item) {
        const inner = typeFromAnnotation(types, item[1] ?? item[2], depth)

        return {
            type: 'array',
            fields: inner.fields,
        }
    }

    const literals = stringsIn(text)

    if (literals.length > 0 && /^(["'`][^"'`]*["'`]\s*\|?\s*)+$/.test(text)) {
        return {
            type: 'string',
            enum: literals,
        }
    }

    if (types.enums.has(text)) {
        return {
            type: 'string',
            enum: types.enums.get(text),
        }
    }

    const simple: Record<string, FieldType> = {
        string: 'string',
        number: 'number',
        boolean: 'boolean',
        object: 'object',
    }

    if (simple[text]) {
        return { type: simple[text] }
    }

    if (text === 'Date') {
        return {
            type: 'string',
            format: 'date',
        }
    }

    return types.classes.has(text)
        ? {
              type: 'object',
              fields: classFields(types, text, depth + 1),
          }
        : { type: 'unknown' }
}

const DECORATOR_TYPE: Record<string, FieldType> = {
    IsString: 'string',
    IsInt: 'integer',
    IsNumber: 'number',
    IsBoolean: 'boolean',
    IsArray: 'array',
    IsObject: 'object',
}

const DECORATOR_FORMAT: Record<string, string> = {
    IsEmail: 'email',
    IsUUID: 'uuid',
    IsUrl: 'url',
    IsURL: 'url',
    IsDate: 'date',
    IsDateString: 'date',
    IsISO8601: 'date',
}

function propertyField(
    types: NodeTypes,
    decorators: string,
    name: string,
    mark: string | undefined,
    annotation: string,
    depth: number,
): ScannedField {
    const calls = [...decorators.matchAll(DECORATOR)].map((match) => ({
        name: match[1],
        args: match[2],
    }))
    const has = (decorator: string) => calls.some((call) => call.name === decorator)
    const field: ScannedField = {
        ...newField(name, 'unknown', mark !== '?' && !has('IsOptional')),
        ...typeFromAnnotation(types, annotation, depth),
    }

    for (const call of calls) {
        const typed = DECORATOR_TYPE[call.name]

        if (typed && field.type !== 'array') {
            field.type = typed
        }

        if (DECORATOR_FORMAT[call.name]) {
            field.format = DECORATOR_FORMAT[call.name]
            field.type = field.type === 'unknown' ? 'string' : field.type
        }
    }

    for (const call of calls) {
        const numbers = call.args.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []

        if (call.name === 'MinLength' || call.name === 'ArrayMinSize') {
            field.minLength = numbers[0]
        } else if (call.name === 'MaxLength' || call.name === 'ArrayMaxSize') {
            field.maxLength = numbers[0]
        } else if (call.name === 'Length') {
            field.minLength = numbers[0]
            field.maxLength = numbers[1]
        } else if (call.name === 'Min' || call.name === 'Max') {
            field[call.name === 'Min' ? 'min' : 'max'] = numbers[0]
        } else if (call.name === 'IsNotEmpty' || call.name === 'IsDefined') {
            field.required = true
            field.minLength = field.type === 'string' ? (field.minLength ?? 1) : field.minLength
        } else if (call.name === 'IsIn') {
            field.enum = stringsIn(call.args)
        } else if (call.name === 'IsEnum') {
            field.enum = types.enums.get(call.args.trim()) ?? field.enum
        } else if (call.name === 'Matches') {
            field.pattern = call.args.match(/\/(.+)\/[gimsuy]*/)?.[1] ?? stringsIn(call.args)[0]
        }
    }

    return field
}

/** Fields of a class, its parent's included; `PartialType(Base)` makes the parent's optional. */
export function classFields(types: NodeTypes, name: string, depth = 0): ScannedField[] | undefined {
    const found = types.classes.get(name)

    if (!found || depth > MAX_FIELD_DEPTH) {
        return undefined
    }

    const fields: ScannedField[] = []
    const parent = found.extends?.match(/(\w+)\s*\(\s*(\w+)/)
    const base = parent ? parent[2] : found.extends?.match(/^(\w+)/)?.[1]
    const isPartial = parent?.[1] === 'PartialType'

    for (const field of base ? (classFields(types, base, depth + 1) ?? []) : []) {
        fields.push(
            isPartial
                ? {
                      ...field,
                      required: false,
                  }
                : field,
        )
    }

    let level = 0
    let checked = 0

    for (const match of found.body.matchAll(PROPERTY)) {
        for (; checked < match.index; checked++) {
            level += braceStep(found.body[checked])
        }

        if (level !== 0 || match[2] === 'constructor' || /\(/.test(match[4])) {
            continue
        }

        const field = propertyField(types, match[1], match[2], match[3], match[4], depth)
        const index = fields.findIndex((known) => known.name === field.name)

        fields.splice(index === -1 ? fields.length : index, index === -1 ? 0 : 1, field)
    }

    return fields
}

// ===================================================================
//
//   Zod and Joi schemas
//
// ===================================================================

function objectFields(
    types: NodeTypes,
    literal: string,
    isJoi: boolean,
    depth: number,
): ScannedField[] {
    const inside = literal.trim().replace(/^\{|\}$/g, '')

    return splitTopLevel(inside).flatMap((entry) => {
        const colon = entry.match(/^\s*(["']?)([\w$-]+)\1\s*:\s*/)

        return colon
            ? [chainField(types, colon[2], entry.slice(colon[0].length), isJoi, depth)]
            : []
    })
}

const BASE_TYPE: Record<string, FieldType> = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    bool: 'boolean',
    array: 'array',
    object: 'object',
    date: 'string',
    enum: 'string',
    nativeEnum: 'string',
    literal: 'string',
}

/** One field from a schema chain, such as `z.string().min(3).optional()` or `Joi.number().required()`. */
function chainField(
    types: NodeTypes,
    name: string,
    expression: string,
    isJoi: boolean,
    depth: number,
): ScannedField {
    const { calls } = readChain(expression)
    const [first, ...rest] = calls
    const referenced = first && first.args === null ? types.schemas.get(first.name) : undefined
    const field: ScannedField = referenced
        ? {
              ...chainField(types, name, referenced, /^\s*joi\./i.test(referenced), depth + 1),
              required: !isJoi,
          }
        : newField(name, BASE_TYPE[first?.name ?? ''] ?? 'unknown', !isJoi)

    if (first?.name === 'date') {
        field.format = 'date'
    }

    if (!referenced && first?.args) {
        applyBase(types, field, first, isJoi, depth)
    }

    for (const call of rest) {
        applyModifier(types, field, call, isJoi, depth)
    }

    return field
}

function applyBase(
    types: NodeTypes,
    field: ScannedField,
    call: Call,
    isJoi: boolean,
    depth: number,
) {
    const args = call.args ?? ''

    if (call.name === 'object' && args.trim().startsWith('{') && depth < MAX_FIELD_DEPTH) {
        field.fields = objectFields(types, args, isJoi, depth + 1)
    } else if (call.name === 'array' && args.trim() && depth < MAX_FIELD_DEPTH) {
        field.fields = chainField(types, 'item', args, isJoi, depth + 1).fields
    } else if (call.name === 'enum' || call.name === 'literal') {
        field.enum = stringsIn(args)
    } else if (call.name === 'nativeEnum') {
        field.enum = types.enums.get(args.trim())
    }
}

function applyModifier(
    types: NodeTypes,
    field: ScannedField,
    call: Call,
    isJoi: boolean,
    depth: number,
) {
    const value = numberIn(call.args)

    switch (call.name) {
        case 'optional':
        case 'nullish':
        case 'default':
            field.required = false
            break

        case 'required':
        case 'nonempty':
            field.required = true
            field.minLength = call.name === 'nonempty' ? 1 : field.minLength
            break

        case 'min':
        case 'gte':
            setBound(field, 'min', value)
            break

        case 'max':
        case 'lte':
            setBound(field, 'max', value)
            break

        case 'length':
            setBound(field, 'min', value)
            setBound(field, 'max', value)
            break

        case 'int':
        case 'integer':
            field.type = 'integer'
            break

        case 'nonnegative':
            field.min = 0
            break

        case 'email':
        case 'uuid':
        case 'url':
            field.format = call.name
            break

        case 'uri':
            field.format = 'url'
            break

        case 'guid':
            field.format = 'uuid'
            break

        case 'datetime':
        case 'isoDate':
            field.format = 'date'
            break

        case 'regex':
        case 'pattern':
            field.pattern = call.args?.match(/\/(.+)\/[gimsuy]*/)?.[1]
            break

        case 'valid':
            field.enum = stringsIn(call.args)
            break

        case 'keys':
            if (call.args && depth < MAX_FIELD_DEPTH) {
                field.fields = objectFields(types, call.args, isJoi, depth + 1)
            }

            break

        case 'items':
            if (call.args && depth < MAX_FIELD_DEPTH) {
                field.fields = chainField(types, 'item', call.args, isJoi, depth + 1).fields
            }

            break
    }
}

/** Fields of the body schema a route's arguments name or hold, or undefined. */
export function schemaIn(types: NodeTypes, text: string): ScannedField[] | undefined {
    const inline = text.match(INLINE_SCHEMA)

    if (inline?.index !== undefined) {
        const { end } = readChain(text, inline.index)
        const expression = text.slice(inline.index, end)

        return chainField(types, 'body', expression, /^joi/i.test(expression), 0).fields
    }

    for (const name of text.match(/[A-Za-z_$][\w$]*/g) ?? []) {
        const expression = types.schemas.get(name)

        if (expression) {
            return chainField(types, 'body', expression, /^\s*joi/i.test(expression), 0).fields
        }
    }

    return undefined
}
