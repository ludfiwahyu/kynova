import type { FieldType, ScannedField } from '#shared/scan.ts'

import { closeOf } from './text.ts'

/** How deep nested classes, structs and schemas are followed. */
export const MAX_FIELD_DEPTH = 4

export interface Call {
    /** The last part of the name: `string` for `z.string`. */
    name: string
    /** The whole name: `z.string`. */
    path: string
    /** The text between the brackets, or null for a bare name. */
    args: string | null
}

const CHAIN_NAME = /\s*\.?\s*([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*/y

/** `z.string().min(3).optional()` as its calls in order, and where the chain ends. */
export function readChain(text: string, from = 0): { calls: Call[];
end: number } {
    const calls: Call[] = []
    let at = from

    for (;;) {
        if (calls.length > 0 && !/^\s*\./.test(text.slice(at, at + 200))) {
            return {
                calls,
                end: at,
            }
        }

        CHAIN_NAME.lastIndex = at
        const match = CHAIN_NAME.exec(text)

        if (!match) {
            return {
                calls,
                end: at,
            }
        }

        const path = match[1].replace(/\s+/g, '')
        const open = CHAIN_NAME.lastIndex
        const name = path.split('.').pop()!
        const close = text[open] === '(' ? closeOf(text, open) : -1

        calls.push({
            name,
            path,
            args: close === -1 ? null : text.slice(open + 1, close - 1),
        })
        at = close === -1 ? open : close
    }
}

/** Splits at `separator` outside every bracket, angle brackets included, and outside strings. */
export function splitTopLevel(text: string, separator = ','): string[] {
    const parts: string[] = []
    let depth = 0
    let quote = ''
    let start = 0

    for (let i = 0; i < text.length; i++) {
        const char = text[i]

        if (quote) {
            if (char === '\\') {
                i++
            } else if (char === quote) {
                quote = ''
            }
        } else if ('"\'`'.includes(char)) {
            quote = char
        } else if ('([{<'.includes(char)) {
            depth++
        } else if (')]}'.includes(char) || (char === '>' && text[i - 1] !== '=' && depth > 0)) {
            depth--
        } else if (char === separator && depth === 0) {
            parts.push(text.slice(start, i).trim())
            start = i + 1
        }
    }

    parts.push(text.slice(start).trim())

    return parts.filter(Boolean)
}

/** How a character changes the brace depth. */
export function braceStep(char: string): number {
    if (char === '{') {
        return 1
    }

    return char === '}' ? -1 : 0
}

export const numberIn = (text: string | null | undefined): number | undefined => {
    const match = text?.match(/-?\d+(?:\.\d+)?/)

    return match ? Number(match[0]) : undefined
}

/** String literals in a text, without their quotes. */
export const stringsIn = (text: string | null | undefined): string[] =>
    [...(text ?? '').matchAll(/(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g)].map((match) => match[2])

/** Sets a lower or upper bound: on the length of strings and arrays, on the value of numbers. */
export function setBound(
    field: ScannedField,
    side: 'min' | 'max',
    value: number | undefined,
): void {
    if (value === undefined) {
        return
    }

    if (field.type === 'number' || field.type === 'integer') {
        field[side] = value
    } else {
        field[side === 'min' ? 'minLength' : 'maxLength'] = value
    }
}

export function newField(name: string, type: FieldType, required: boolean): ScannedField {
    return {
        name,
        type,
        required,
    }
}
