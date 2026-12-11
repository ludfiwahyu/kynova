import type { FieldType, ScannedField } from '#shared/scan.ts'

import {
    braceStep,
    MAX_FIELD_DEPTH,
    newField,
    numberIn,
    splitTopLevel,
    stringsIn,
} from './fields.ts'
import { closeOf } from './text.ts'
import type { SourceFile } from './types.ts'

const CLASS = /\bclass\s+(\w+)(?:\s*<[^>{]*>)?(?:\s+extends\s+(\w+))?[^{;]*\{/g
const RECORD = /\brecord\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g
const ENUM = /\benum\s+(\w+)\s*\{([^};]*)/g
const ANNOTATION = /@([\w.]+)(?:\s*\(((?:[^()]|\([^()]*\))*)\))?/g
const FIELD =
    /((?:@[\w.]+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)((?:(?:private|protected|public|final|static|transient|volatile)\s+)*)([\w.]+(?:\s*<[^;=()]*>)?(?:\[\])?)\s+(\w+)\s*(?:=[^;]*)?;/g

const NUMBERS = new Set([
    'int',
    'Integer',
    'long',
    'Long',
    'short',
    'Short',
    'byte',
    'Byte',
    'BigInteger',
])
const DECIMALS = new Set(['double', 'Double', 'float', 'Float', 'BigDecimal'])
const DATES = new Set([
    'LocalDate',
    'LocalDateTime',
    'Instant',
    'Date',
    'OffsetDateTime',
    'ZonedDateTime',
])
const LISTS = /^(?:List|Set|Collection|Iterable)\s*<\s*([\w.]+)\s*>$|^([\w.]+)\[\]$/

interface JavaType {
    /** `Type name` pieces, with annotations, of a record header; or the body of a class. */
    record: string[] | null
    body: string
    parent: string | null
}

export interface JavaTypes {
    types: Map<string, JavaType>
    enums: Map<string, string[]>
}

export function collectJavaTypes(files: SourceFile[]): JavaTypes {
    const found: JavaTypes = {
        types: new Map(),
        enums: new Map(),
    }

    for (const { text } of files) {
        for (const match of text.matchAll(CLASS)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open, '"')

            if (end !== -1) {
                found.types.set(match[1], {
                    record: null,
                    body: text.slice(open + 1, end - 1),
                    parent: match[2] ?? null,
                })
            }
        }

        for (const match of text.matchAll(RECORD)) {
            const open = match.index + match[0].length - 1
            const end = closeOf(text, open, '"')

            if (end !== -1) {
                found.types.set(match[1], {
                    record: splitTopLevel(text.slice(open + 1, end - 1)),
                    body: '',
                    parent: null,
                })
            }
        }

        for (const match of text.matchAll(ENUM)) {
            found.enums.set(
                match[1],
                splitTopLevel(match[2])
                    .map((entry) => entry.match(/^(\w+)/)?.[1])
                    .filter((name): name is string => Boolean(name)),
            )
        }
    }

    return found
}

function typed(
    found: JavaTypes,
    type: string,
    depth: number,
): Pick<ScannedField, 'type' | 'fields' | 'enum' | 'format'> {
    const bare = type
        .replace(/^java\.\w+\./, '')
        .split('.')
        .pop()!
        .trim()
    const list = type.match(LISTS)

    if (list) {
        return {
            type: 'array',
            fields: dtoFields(found, (list[1] ?? list[2]).split('.').pop()!, depth + 1),
        }
    }

    const simple: Record<string, FieldType> = {
        String: 'string',
        char: 'string',
        Character: 'string',
        boolean: 'boolean',
        Boolean: 'boolean',
        UUID: 'string',
    }

    if (simple[bare]) {
        return {
            type: simple[bare],
            ...(bare === 'UUID' && { format: 'uuid' }),
        }
    }

    if (NUMBERS.has(bare) || DECIMALS.has(bare)) {
        return { type: NUMBERS.has(bare) ? 'integer' : 'number' }
    }

    if (DATES.has(bare)) {
        return {
            type: 'string',
            format: 'date',
        }
    }

    if (found.enums.has(bare)) {
        return {
            type: 'string',
            enum: found.enums.get(bare),
        }
    }

    if (/^Map\s*</.test(bare)) {
        return { type: 'object' }
    }

    const fields = dtoFields(found, bare, depth + 1)

    return fields
        ? {
              type: 'object',
              fields,
          }
        : { type: 'unknown' }
}

/** A value inside an annotation: `min = 3` by name, or the bare first value. */
function annotationValue(args: string | undefined, name: string): string | undefined {
    const named = args?.match(new RegExp(String.raw`\b${name}\s*=\s*([^,)]+)`))?.[1]

    return named ?? (args && !/=/.test(args) && name === 'value' ? args : undefined)
}

function javaField(
    found: JavaTypes,
    annotations: string,
    type: string,
    name: string,
    depth: number,
): ScannedField {
    const field: ScannedField = {
        ...newField(name, 'unknown', false),
        ...typed(found, type, depth),
    }

    // A primitive can never be missing.
    field.required = /^(?:int|long|short|byte|double|float|boolean|char)$/.test(type)

    for (const match of annotations.matchAll(ANNOTATION)) {
        const kind = match[1].split('.').pop()
        const args = match[2]

        switch (kind) {
            case 'NotNull':
                field.required = true
                break

            case 'NotBlank':
            case 'NotEmpty':
                field.required = true
                field.minLength = 1
                break

            case 'Size':
                field.minLength = numberIn(annotationValue(args, 'min'))
                field.maxLength = numberIn(annotationValue(args, 'max'))
                break

            case 'Min':
            case 'DecimalMin':
                field.min = numberIn(stringsIn(args)[0] ?? annotationValue(args, 'value'))
                break

            case 'Max':
            case 'DecimalMax':
                field.max = numberIn(stringsIn(args)[0] ?? annotationValue(args, 'value'))
                break

            case 'PositiveOrZero':
                field.min = 0
                break

            case 'Email':
                field.format = 'email'
                break

            case 'Pattern':
                field.pattern = stringsIn(annotationValue(args, 'regexp'))[0]
                break

            case 'JsonProperty':
                field.name = stringsIn(args)[0] ?? field.name
                break
        }
    }

    return field
}

/** Fields of a class (its parent's first) or record, followed into nested types. */
export function dtoFields(found: JavaTypes, name: string, depth = 0): ScannedField[] | undefined {
    const type = found.types.get(name)

    if (!type || depth > MAX_FIELD_DEPTH) {
        return undefined
    }

    if (type.record) {
        return type.record.flatMap((component) => {
            const match = component.match(
                /^((?:@[\w.]+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)([\w.<>[\], ?]+?)\s+(\w+)$/,
            )

            return match ? [javaField(found, match[1], match[2].trim(), match[3], depth)] : []
        })
    }

    const fields = type.parent ? (dtoFields(found, type.parent, depth + 1) ?? []) : []
    let level = 0
    let checked = 0

    for (const match of type.body.matchAll(FIELD)) {
        for (; checked < match.index; checked++) {
            level += braceStep(type.body[checked])
        }

        if (level === 0 && !/\bstatic\b/.test(match[2]) && match[3] !== 'return') {
            fields.push(javaField(found, match[1], match[3], match[4], depth))
        }
    }

    return fields
}

/** The `@RequestBody` type of a handler whose signature follows `from`. */
export function requestBodyType(text: string, from: number): string | undefined {
    const brace = text.indexOf('{', from)
    const signature = text.slice(from, brace === -1 ? undefined : brace)

    return signature
        .match(
            /@RequestBody\b(?:\s*\([^)]*\))?\s+(?:@[\w.]+(?:\([^)]*\))?\s+)*(?:final\s+)?([\w.]+)/,
        )?.[1]
        .split('.')
        .pop()
}
