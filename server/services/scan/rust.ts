import type { ScannedRoute } from '#shared/scan.ts'

import { METHODS } from './config.ts'
import { joinPaths } from './paths.ts'
import { collectRustTypes, handlerBody } from './rustFields.ts'
import { blankComments, closeOf, lineOf, splitArguments, stringLiteral } from './text.ts'
import type { Extraction, SourceFile } from './types.ts'

const VERBS = METHODS.join('|')
const FRAMEWORK = /axum|actix_web|actix-web|rocket|warp|poem/
const ATTRIBUTE = new RegExp(
    String.raw`#\[\s*(?:\w+::)*(${VERBS})\s*\(\s*"([^"]*)"[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)`,
    'g',
)
const ROUTE_CALL = /\.\s*route\s*\(/g
const RESOURCE = /\bresource\s*\(\s*"([^"]*)"\s*\)/g
const SCOPE = /\bscope\s*\(\s*"([^"]*)"\s*\)/g
const NEST = /\.\s*nest\s*\(/g
const MOUNT = /\.\s*mount\s*\(\s*"([^"]*)"\s*,\s*routes!\s*\[([^\]]*)\]/g
const FUNCTION = /\bfn\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g
const METHOD_CALL = new RegExp(String.raw`(?:^|[^\w])(?:\w+::)*(${VERBS}|any)\s*\(\s*([\w:]*)`, 'g')
const TO_HANDLER = /\.\s*to\s*\(\s*([\w:]+)/

interface Verb {
    verb: string
    handler: string | null
}

const lastSegment = (path: string | undefined) => path?.split('::').pop() || null
const SERVICE = /\.\s*service\s*\(\s*(?:\w+::)*(\w+)\s*\)/g

interface Range {
    start: number
    end: number
    prefix: string
}

interface FunctionMount {
    name: string
    prefix: string
    /** The function the mount call sits in, whose own prefix comes first. */
    inside: string | null
    file: string
    at: number
}

interface FunctionRange {
    name: string
    start: number
    end: number
}

/** Where `open`'s enclosing `(...)` group ends, or the end of the statement when there is none. */
function enclosingEnd(text: string, from: number): number {
    let depth = 0

    for (let i = from - 1; i >= 0; i--) {
        if (text[i] === ')') {
            depth++
        } else if (text[i] === '(') {
            if (depth === 0) {
                return closeOf(text, i, '"')
            }

            depth--
        } else if (text[i] === ';' || text[i] === '{') {
            break
        }
    }

    const semicolon = text.indexOf(';', from)

    return semicolon === -1 ? text.length : semicolon
}

function functionsOf(text: string): FunctionRange[] {
    const ranges: FunctionRange[] = []

    for (const match of text.matchAll(FUNCTION)) {
        const open = text.indexOf('{', match.index)
        const end = open === -1 ? -1 : closeOf(text, open, '"')

        if (end !== -1) {
            ranges.push({
                name: match[1],
                start: open,
                end,
            })
        }
    }

    return ranges
}

/** The innermost function whose body holds `at`. */
function functionAt(functions: FunctionRange[], at: number): string | null {
    return (
        functions.filter((fn) => fn.start < at && at < fn.end).sort((a, b) => b.start - a.start)[0]
            ?.name ?? null
    )
}

/** axum, actix-web and Rocket. Routers mounted from another function are followed by function name. */
export function extractRust(sources: SourceFile[]): Extraction {
    const all = sources
        .filter((file) => file.path.endsWith('.rs'))
        .map((file) => ({
            path: file.path,
            text: blankComments(file.text, '"'),
        }))
    // Body structs often live in files that never name the framework.
    const types = collectRustTypes(all)
    const files = all.filter((file) => FRAMEWORK.test(file.text))
    const ranges = new Map<string, Range[]>()
    const mounts: FunctionMount[] = []
    const functions = new Map<string, FunctionRange[]>()

    for (const file of files) {
        const { text } = file
        const here: Range[] = []
        const inFunctions = functionsOf(text)
        const insideOf = (at: number) => functionAt(inFunctions, at)

        for (const match of text.matchAll(NEST)) {
            const open = match.index + match[0].length - 1
            const args = splitArguments(text, open)
            const prefix = stringLiteral(args[0])
            const end = closeOf(text, open, '"')

            if (prefix === null || end === -1) {
                continue
            }

            here.push({
                start: open,
                end,
                prefix,
            })

            const called = args[1]?.match(/^(?:[\w:]+::)?(\w+)\s*\(/)?.[1]

            if (called) {
                mounts.push({
                    name: called,
                    prefix,
                    inside: insideOf(match.index),
                    file: file.path,
                    at: match.index,
                })
            }
        }

        for (const match of text.matchAll(SCOPE)) {
            const end = enclosingEnd(text, match.index)

            here.push({
                start: match.index,
                end,
                prefix: match[1],
            })

            for (const service of text.slice(match.index, end).matchAll(SERVICE)) {
                mounts.push({
                    name: service[1],
                    prefix: match[1],
                    inside: insideOf(match.index),
                    file: file.path,
                    at: match.index,
                })
            }
        }

        for (const match of text.matchAll(MOUNT)) {
            for (const name of match[2].split(',')) {
                mounts.push({
                    name: name.trim().replace(/^.*::/, ''),
                    prefix: match[1],
                    inside: insideOf(match.index),
                    file: file.path,
                    at: match.index,
                })
            }
        }

        ranges.set(file.path, here)
        functions.set(file.path, inFunctions)
    }

    /** The prefixes of the `nest` and `scope` calls around `at`, outermost first. */
    function rangesAt(file: string, at: number): string[] {
        return (ranges.get(file) ?? [])
            .filter((range) => range.start < at && at < range.end)
            .sort((a, b) => a.start - b.start)
            .map((range) => range.prefix)
    }

    function prefixOfFunction(name: string | null, seen: Set<string> = new Set()): string[] {
        const into = mounts.filter((mount) => mount.name === name)

        if (!name || into.length === 0 || seen.has(name)) {
            return ['']
        }

        const next = new Set(seen).add(name)

        return into
            .flatMap((mount) =>
                prefixOfFunction(mount.inside, next).map((outer) =>
                    joinPaths(outer, ...rangesAt(mount.file, mount.at), mount.prefix),
                ),
            )
            .slice(0, 6)
    }

    function placed(
        file: string,
        text: string,
        at: number,
        path: string,
        verbs: Verb[],
        fnName: string | null,
    ): ScannedRoute[] {
        const inRanges = rangesAt(file, at)

        return prefixOfFunction(fnName).flatMap((outer) =>
            verbs.map(({ verb, handler }) => {
                const body = handlerBody(types, handler)

                return {
                    method: verb === 'any' ? 'GET' : verb.toUpperCase(),
                    path: joinPaths(outer, ...inRanges, path),
                    file,
                    line: lineOf(text, at),
                    framework: 'Rust',
                    ...(body?.length ? { body } : {}),
                }
            }),
        )
    }

    const routes: ScannedRoute[] = []

    for (const file of files) {
        const { text } = file

        for (const match of text.matchAll(ATTRIBUTE)) {
            routes.push(
                ...placed(
                    file.path,
                    text,
                    match.index,
                    match[2],
                    [
                        {
                            verb: match[1],
                            handler: match[3],
                        },
                    ],
                    match[3],
                ),
            )
        }

        for (const match of text.matchAll(ROUTE_CALL)) {
            const open = match.index + match[0].length - 1
            const args = splitArguments(text, open)
            const path = stringLiteral(args[0])

            if (path === null || args.length < 2) {
                continue
            }

            const verbs = [...args[1].matchAll(METHOD_CALL)].map((verb) => ({
                verb: verb[1],
                handler: lastSegment(verb[2] || args[1].slice(verb.index).match(TO_HANDLER)?.[1]),
            }))
            const fnName = functionAt(functions.get(file.path) ?? [], match.index)

            routes.push(...placed(file.path, text, match.index, path, verbs, fnName))
        }

        for (const match of text.matchAll(RESOURCE)) {
            const end = enclosingEnd(text, match.index)
            const chain = text.slice(match.index + match[0].length, end)
            const stop = chain.search(/\)\s*\.\s*(?:service|app_data)\b/)
            const own = chain.slice(0, stop === -1 ? chain.length : stop)
            const verbs = [
                ...own.matchAll(new RegExp(String.raw`web::(${VERBS})\s*\(\s*\)`, 'g')),
            ].map((verb) => ({
                verb: verb[1],
                handler: lastSegment(own.slice(verb.index).match(TO_HANDLER)?.[1]),
            }))
            const fnName = functionAt(functions.get(file.path) ?? [], match.index)

            routes.push(...placed(file.path, text, match.index, match[1], verbs, fnName))
        }
    }

    return {
        routes,
        notes:
            routes.length > 0
                ? ['Rust routers built in other crates or by macros are not followed.']
                : [],
    }
}
