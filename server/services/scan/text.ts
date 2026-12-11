/** Replaces comments with spaces, keeping line breaks and every other index, and leaving strings alone. */
export function blankComments(text: string, quotes: string): string {
    let out = ''
    let quote = ''

    for (let i = 0; i < text.length; i++) {
        const char = text[i]
        const next = text[i + 1]

        if (quote) {
            out += char

            if (char === '\\') {
                out += next ?? ''
                i++
            } else if (char === quote) {
                quote = ''
            }

            continue
        }

        if (char === '/' && next === '/') {
            while (i < text.length && text[i] !== '\n') {
                out += ' '
                i++
            }

            i--
            continue
        }

        if (char === '/' && next === '*') {
            const end = text.indexOf('*/', i + 2)
            const stop = end === -1 ? text.length : end + 2

            out += text.slice(i, stop).replace(/[^\n]/g, ' ')
            i = stop - 1
            continue
        }

        if (quotes.includes(char)) {
            quote = char
        }

        out += char
    }

    return out
}

export function lineOf(text: string, index: number): number {
    let line = 1

    for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
        line++
    }

    return line
}

/** Index just after the bracket that closes the one at `openIndex`, or -1. Strings are skipped. */
export function closeOf(text: string, openIndex: number, quotes = '"\'`'): number {
    const open = text[openIndex]
    const close = {
        '(': ')',
        '{': '}',
        '[': ']',
    }[open]
    let depth = 0
    let quote = ''

    for (let i = openIndex; i < text.length; i++) {
        const char = text[i]

        if (quote) {
            if (char === '\\') {
                i++
            } else if (char === quote) {
                quote = ''
            }
        } else if (quotes.includes(char)) {
            quote = char
        } else if (char === open) {
            depth++
        } else if (char === close) {
            depth--

            if (depth === 0) {
                return i + 1
            }
        }
    }

    return -1
}

/** The text between the brackets that open at `openIndex`, split at top-level commas. */
export function splitArguments(text: string, openIndex: number): string[] {
    const end = closeOf(text, openIndex)

    if (end === -1) {
        return []
    }

    const inside = text.slice(openIndex + 1, end - 1)
    const parts: string[] = []
    let depth = 0
    let quote = ''
    let start = 0

    for (let i = 0; i < inside.length; i++) {
        const char = inside[i]

        if (quote) {
            if (char === '\\') {
                i++
            } else if (char === quote) {
                quote = ''
            }
        } else if ('"\'`'.includes(char)) {
            quote = char
        } else if ('([{'.includes(char)) {
            depth++
        } else if (')]}'.includes(char)) {
            depth--
        } else if (char === ',' && depth === 0) {
            parts.push(inside.slice(start, i).trim())
            start = i + 1
        }
    }

    parts.push(inside.slice(start).trim())

    return parts.filter(Boolean)
}

/** The text of a string literal argument, or null when the argument is anything else. */
export function stringLiteral(argument: string | undefined): string | null {
    const match = argument?.match(/^(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1$/)

    return match && !match[2].includes('${') ? match[2] : null
}
