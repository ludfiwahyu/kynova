export type DiffKind = 'same' | 'added' | 'removed'

export interface DiffLine {
    kind: DiffKind
    text: string
}

/** Above this many line pairs the changed middle is shown as all removed, then all added. */
const MAX_PAIRS = 4_000_000

const as = (kind: DiffKind, lines: string[]) =>
    lines.map((text) => ({
        kind,
        text,
    }))

/** The longest run of lines both sides keep, in order; the rest is removed or added. */
function diffMiddle(a: string[], b: string[]): DiffLine[] {
    if (a.length * b.length > MAX_PAIRS) {
        return [...as('removed', a), ...as('added', b)]
    }

    // common[i][j]: lines shared by a from i and b from j.
    const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))

    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            common[i][j] =
                a[i] === b[j]
                    ? common[i + 1][j + 1] + 1
                    : Math.max(common[i + 1][j], common[i][j + 1])
        }
    }

    const lines: DiffLine[] = []
    let i = 0
    let j = 0

    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            lines.push(...as('same', [a[i]]))
            i++
            j++
        } else if (common[i + 1][j] >= common[i][j + 1]) {
            lines.push(...as('removed', [a[i++]]))
        } else {
            lines.push(...as('added', [b[j++]]))
        }
    }

    return [...lines, ...as('removed', a.slice(i)), ...as('added', b.slice(j))]
}

/** Both texts as one, line by line, as VS Code's inline diff shows them. */
export function lineDiff(before: string, after: string): DiffLine[] {
    const a = before ? before.split('\n') : []
    const b = after ? after.split('\n') : []
    let start = 0
    let end = 0

    while (start < a.length && start < b.length && a[start] === b[start]) {
        start++
    }

    while (
        end < a.length - start &&
        end < b.length - start &&
        a[a.length - 1 - end] === b[b.length - 1 - end]
    ) {
        end++
    }

    return [
        ...as('same', a.slice(0, start)),
        ...diffMiddle(a.slice(start, a.length - end), b.slice(start, b.length - end)),
        ...as('same', a.slice(a.length - end)),
    ]
}
