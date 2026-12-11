import type { ScannedRoute } from '#shared/scan.ts'

import { collectGoTypes, type GoTypes, handlerBody } from './goFields.ts'
import { joinPaths } from './paths.ts'
import { blankComments, closeOf, lineOf, splitArguments } from './text.ts'
import type { Extraction, SourceFile } from './types.ts'

const FRAMEWORK =
    /"net\/http"|gin-gonic\/gin|labstack\/echo|gofiber\/fiber|go-chi\/chi|gorilla\/mux|julienschmidt\/httprouter/
const NOT_A_SERVER = new Set(['client', 'resty', 'req', 'request'])
const VERB = String.raw`GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|Get|Post|Put|Patch|Delete|Head|Options|Any|All`
const CALL = new RegExp(
    String.raw`\b(\w+)\s*\.\s*(${VERB}|HandleFunc|Handle)\s*\(\s*"([^"]*)"(?:\s*,\s*"([^"]*)")?`,
    'g',
)
const GROUP =
    /\b(\w+)\s*:?=\s*(\w+)\s*\.\s*(?:Group|Party)\s*\(\s*"([^"]*)"|\b(\w+)\s*:?=\s*(\w+)\s*\.\s*PathPrefix\s*\(\s*"([^"]*)"\s*\)\s*\.\s*Subrouter\s*\(\s*\)/g
const CHI_ROUTE = /\b(\w+)\s*\.\s*Route\s*\(\s*"([^"]*)"\s*,\s*func\s*\(\s*(\w+)[^)]*\)\s*\{/g
const GORILLA_METHODS = /^[^\n;]*?\)\s*\.\s*Methods\s*\(\s*"([A-Z]+)"/
const HTTP_METHOD = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/
const PATTERN_WITH_METHOD = /^([A-Z]+)\s+(\/.*)$/

interface Scope {
    name: string
    prefix: string
    parent: string
    /** Where it starts and, for a chi `Route`, where it ends. */
    start: number
    end: number
}

function scopesOf(text: string): Scope[] {
    const scopes: Scope[] = []

    for (const match of text.matchAll(GROUP)) {
        scopes.push({
            name: match[1] ?? match[4],
            parent: match[2] ?? match[5],
            prefix: match[3] ?? match[6],
            start: match.index,
            end: Infinity,
        })
    }

    for (const match of text.matchAll(CHI_ROUTE)) {
        const open = match.index + match[0].length - 1

        scopes.push({
            name: match[3],
            parent: match[1],
            prefix: match[2],
            start: open,
            end: closeOf(text, open),
        })
    }

    return scopes
}

/** The prefix a receiver carries at `at`: the latest group or chi scope that names it, and its parents. */
function prefixAt(scopes: Scope[], receiver: string, at: number, depth = 0): string {
    const scope = scopes
        .filter(
            (candidate) =>
                candidate.name === receiver && candidate.start < at && at < candidate.end,
        )
        .sort((a, b) => b.start - a.start)[0]

    if (!scope || depth > 8) {
        return ''
    }

    return joinPaths(prefixAt(scopes, scope.parent, scope.start, depth + 1), scope.prefix)
}

/** The body struct of the handler, the route call's last argument. */
function withBody(types: GoTypes, text: string, open: number) {
    const handler = splitArguments(text, open).pop()
    const body = handler ? handlerBody(types, handler) : undefined

    return body?.length ? { body } : {}
}

/** gin, echo, fiber, chi, gorilla/mux, httprouter and net/http. */
export function extractGo(sources: SourceFile[]): Extraction {
    const routes: ScannedRoute[] = []
    const notes: string[] = []

    const all = sources
        .filter((candidate) => candidate.path.endsWith('.go'))
        .map((file) => ({
            path: file.path,
            text: blankComments(file.text, '"\'`'),
        }))
    const types = collectGoTypes(all)

    for (const file of all) {
        if (!FRAMEWORK.test(file.text)) {
            continue
        }

        const { text } = file
        const scopes = scopesOf(text)

        for (const match of text.matchAll(CALL)) {
            const [whole, receiver, verb, first, second] = match

            if (NOT_A_SERVER.has(receiver)) {
                continue
            }

            let method = verb.toUpperCase()
            let path = first

            if (verb === 'Handle' && HTTP_METHOD.test(first) && second !== undefined) {
                method = first
                path = second
            } else if (verb === 'Handle' || verb === 'HandleFunc') {
                const pattern = first.match(PATTERN_WITH_METHOD)
                const after = text.slice(match.index + whole.length)
                const listed = after.match(GORILLA_METHODS)?.[1]

                method = listed ?? pattern?.[1] ?? 'GET'
                path = pattern?.[2] ?? first
            } else if (verb.toUpperCase() === 'ANY' || verb.toUpperCase() === 'ALL') {
                method = 'GET'
            }

            if (!path.startsWith('/')) {
                continue
            }

            routes.push({
                method,
                path: joinPaths(prefixAt(scopes, receiver, match.index), path),
                file: file.path,
                line: lineOf(text, match.index),
                framework: 'Go',
                ...withBody(types, text, match.index + whole.indexOf('(')),
            })
        }
    }

    if (routes.length > 0) {
        notes.push('Go route groups passed to other functions are not followed.')
    }

    return {
        routes,
        notes,
    }
}
