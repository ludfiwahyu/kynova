import path from 'node:path'

import type { ScannedField, ScannedRoute } from '#shared/scan.ts'

import { METHODS } from './config.ts'
import { classFields, collectNodeTypes, type NodeTypes, schemaIn } from './nodeFields.ts'
import { joinPaths } from './paths.ts'
import { blankComments, closeOf, lineOf, splitArguments, stringLiteral } from './text.ts'
import type { Extraction, SourceFile } from './types.ts'

const NODE_FILE = /\.(?:[cm]?[jt]sx?)$/
const FRAMEWORK_MODULE =
    /(?:from\s+|require\(\s*)["'](?:express|fastify|koa|@koa\/router|koa-router|@hono\/[\w-]+|hono|restify|elysia|@fastify\/[\w-]+)["']/
const SERVER_NAMES = new Set(['app', 'router', 'fastify', 'server', 'route', 'routes'])
const NOT_A_SERVER = new Set(['axios', 'http', 'https', 'request', 'supertest', 'got', 'ky', 'cy'])
const VERBS = `${METHODS.join('|')}|all`
const MODULE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']

const CALL = new RegExp(String.raw`\b([A-Za-z_$][\w$]*)\s*\.\s*(${VERBS})\s*\(`, 'g')
const ROUTE_CHAIN = /\b([A-Za-z_$][\w$]*)\s*\.\s*route\s*\(/g
const CHAINED_VERB = new RegExp(String.raw`^\s*\.\s*(${VERBS})\s*\(`)
const MOUNT = /\b([A-Za-z_$][\w$]*)\s*\.\s*(use|register|route)\s*\(/g
const OWN_PREFIX =
    /\b([A-Za-z_$][\w$]*)\s*=\s*new\s+(?:Router|Hono|Elysia)\s*\(\s*\{[^}]*?prefix\s*:\s*(["'`])([^"'`]*)\2/g
const IMPORT_FROM = /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+(["'])([^"']+)\2/g
const REQUIRE = /(?:const|let|var)\s+([\w${}\s,:]+?)\s*=\s*require\(\s*(["'])([^"']+)\2\s*\)/g

const CONTROLLER = /@Controller\s*\(/g
const NEST_VERB = /@(Get|Post|Put|Patch|Delete|Head|Options|All)\s*\(/g
const BODY_PARAMETER = /@Body\s*\(\s*\)\s*\w+\s*\??\s*:\s*(\w+)/
const GLOBAL_PREFIX = /setGlobalPrefix\s*\(\s*(["'`])([^"'`]*)\1/

interface Mount {
    from: string
    receiver: string
    prefix: string
    target: { file: string } | { receiver: string }
}

interface Found {
    file: string
    receiver: string
    method: string
    path: string
    line: number
    /** The route's other arguments: middleware and handler, where a body schema is named. */
    rest: string
}

const withBody = (body: ScannedField[] | undefined) => (body?.length ? { body } : {})

const methodOf = (verb: string) => (verb.toLowerCase() === 'all' ? 'GET' : verb.toUpperCase())

/** `./users` from `src/app.ts` is `src/users.ts` when that file was read. */
function resolveModule(from: string, spec: string, known: Set<string>): string | null {
    if (!spec.startsWith('.')) {
        return null
    }

    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
    const bare = base.replace(/\.[cm]?[jt]sx?$/, '')

    for (const stem of [base, bare]) {
        for (const extension of MODULE_EXTENSIONS) {
            for (const candidate of [`${stem}${extension}`, `${stem}/index${extension}`]) {
                if (known.has(candidate)) {
                    return candidate
                }
            }
        }
    }

    return null
}

/** Local names an `import` or `require` binds, each with the file it came from. */
function importsOf(file: SourceFile, known: Set<string>): Map<string, string> {
    const imports = new Map<string, string>()

    for (const pattern of [IMPORT_FROM, REQUIRE]) {
        for (const match of file.text.matchAll(pattern)) {
            const target = resolveModule(file.path, match[3], known)

            if (!target) {
                continue
            }

            for (const name of match[1].replace(/[{}*]/g, ' ').split(/[,\s]+/)) {
                const local = name.replace(/^.*:/, '')

                if (/^[A-Za-z_$][\w$]*$/.test(local) && local !== 'as' && local !== 'type') {
                    imports.set(local, target)
                }
            }
        }
    }

    for (const match of file.text.matchAll(/(\w+)\s+as\s+(\w+)/g)) {
        const target = imports.get(match[1])

        if (target) {
            imports.set(match[2], target)
        }
    }

    return imports
}

function prefixesOf(
    file: string,
    receiver: string,
    mounts: Mount[],
    own: Map<string, string>,
    seen: Set<string> = new Set(),
): string[] {
    const key = `${file}#${receiver}`

    if (seen.has(key)) {
        return ['']
    }

    const into = mounts.filter(
        (mount) =>
            ('file' in mount.target && mount.target.file === file) ||
            ('receiver' in mount.target &&
                mount.from === file &&
                mount.target.receiver === receiver),
    )
    const self = own.get(key) ?? ''

    if (into.length === 0) {
        return [self]
    }

    const next = new Set(seen).add(key)

    return into
        .flatMap((mount) =>
            prefixesOf(mount.from, mount.receiver, mounts, own, next).map((parent) =>
                joinPaths(parent, mount.prefix, self),
            ),
        )
        .slice(0, 6)
}

/** Express, Fastify, Koa Router, Hono and similar: `app.get('/x', ...)`, mounted with `use` or `register`. */
function scanRouters(files: SourceFile[], types: NodeTypes): ScannedRoute[] {
    const known = new Set(files.map((file) => file.path))
    const found: Found[] = []
    const mounts: Mount[] = []
    const own = new Map<string, string>()

    for (const file of files) {
        const { text } = file

        if (text.includes('@Controller')) {
            continue
        }

        const isServerFile = FRAMEWORK_MODULE.test(text)
        const imports = importsOf(file, known)

        for (const match of text.matchAll(CALL)) {
            const [, receiver, verb] = match

            if (NOT_A_SERVER.has(receiver) || !(isServerFile || SERVER_NAMES.has(receiver))) {
                continue
            }

            const args = splitArguments(text, match.index + match[0].length - 1)
            const literal = stringLiteral(args[0])

            if (literal?.startsWith('/')) {
                found.push({
                    file: file.path,
                    receiver,
                    method: methodOf(verb),
                    path: literal,
                    line: lineOf(text, match.index),
                    rest: args.slice(1).join(','),
                })
            }
        }

        for (const match of text.matchAll(ROUTE_CHAIN)) {
            const open = match.index + match[0].length - 1
            const args = splitArguments(text, open)
            const literal = stringLiteral(args[0])

            if (
                args.length !== 1 ||
                !literal?.startsWith('/') ||
                !(isServerFile || SERVER_NAMES.has(match[1]))
            ) {
                continue
            }

            let cursor = closeOf(text, open)

            for (let step = CHAINED_VERB.exec(text.slice(cursor)); step;) {
                found.push({
                    file: file.path,
                    receiver: match[1],
                    method: methodOf(step[1]),
                    path: literal,
                    line: lineOf(text, match.index),
                    rest: splitArguments(text, cursor + step[0].length - 1).join(','),
                })
                cursor = closeOf(text, cursor + step[0].length - 1)
                step = cursor === -1 ? null : CHAINED_VERB.exec(text.slice(cursor))
            }
        }

        for (const match of text.matchAll(OWN_PREFIX)) {
            own.set(`${file.path}#${match[1]}`, match[3])
        }

        for (const match of text.matchAll(MOUNT)) {
            const [, receiver, verb] = match
            const args = splitArguments(text, match.index + match[0].length - 1)
            const literal = stringLiteral(args[0])
            const prefix =
                literal ?? args.join(',').match(/prefix\s*:\s*(["'`])([^"'`]*)\1/)?.[2] ?? ''

            if (verb === 'route' && (args.length < 2 || literal === null)) {
                continue
            }

            const subject = verb === 'register' ? args[0] : args[args.length - 1]
            const required = subject?.match(/require\(\s*(["'])([^"']+)\1\s*\)/)
            const name = subject?.match(/^([A-Za-z_$][\w$]*)/)?.[1]
            const target =
                (required && resolveModule(file.path, required[2], known)) ||
                (name ? imports.get(name) : undefined)

            if (target) {
                mounts.push({
                    from: file.path,
                    receiver,
                    prefix,
                    target: { file: target },
                })
            } else if (
                name &&
                new RegExp(String.raw`\b${name.replace(/\$/g, '\\$')}\s*=`).test(text)
            ) {
                mounts.push({
                    from: file.path,
                    receiver,
                    prefix,
                    target: { receiver: name },
                })
            }
        }
    }

    return found.flatMap((route) =>
        prefixesOf(route.file, route.receiver, mounts, own).map((prefix) => ({
            method: route.method,
            path: joinPaths(prefix, route.path),
            file: route.file,
            line: route.line,
            framework: 'Express-style router',
            ...withBody(schemaIn(types, route.rest)),
        })),
    )
}

/** NestJS: `@Controller('users')` with `@Get(':id')` methods, under an optional global prefix. */
function scanNest(files: SourceFile[], types: NodeTypes): ScannedRoute[] {
    const globalPrefix =
        files
            .map((file) => file.text.match(GLOBAL_PREFIX)?.[2])
            .find((value) => value !== undefined) ?? ''
    const routes: ScannedRoute[] = []

    for (const file of files) {
        const { text } = file

        if (!text.includes('@Controller')) {
            continue
        }

        const controllers = [...text.matchAll(CONTROLLER)].map((match) => {
            const args = splitArguments(text, match.index + match[0].length - 1)
            const prefix =
                stringLiteral(args[0]) ?? args[0]?.match(/path\s*:\s*(["'`])([^"'`]*)\1/)?.[2]

            return {
                at: match.index,
                prefix: prefix ?? '',
            }
        })

        const verbs = [...text.matchAll(NEST_VERB)]

        for (const [index, match] of verbs.entries()) {
            const controller = controllers.findLast((candidate) => candidate.at < match.index)

            if (!controller) {
                continue
            }

            const args = splitArguments(text, match.index + match[0].length - 1)

            if (args.length > 0 && stringLiteral(args[0]) === null) {
                continue
            }

            const handler = text.slice(match.index, verbs[index + 1]?.index ?? text.length)
            const dto = handler.match(BODY_PARAMETER)?.[1]

            routes.push({
                method: methodOf(match[1]),
                path: joinPaths(globalPrefix, controller.prefix, stringLiteral(args[0]) ?? ''),
                file: file.path,
                line: lineOf(text, match.index),
                framework: 'NestJS',
                ...withBody(dto ? classFields(types, dto) : undefined),
            })
        }
    }

    return routes
}

export function extractNode(sources: SourceFile[]): Extraction {
    const files = sources
        .filter((file) => NODE_FILE.test(file.path))
        .map((file) => ({
            path: file.path,
            text: blankComments(file.text, '"\'`'),
        }))
    const notes: string[] = []
    const types = collectNodeTypes(files)
    const nest = scanNest(files, types)
    const routers = scanRouters(files, types)

    if (routers.length > 0) {
        notes.push('Routers mounted from code the scan could not follow keep only their own path.')
    }

    return {
        routes: [...nest, ...routers],
        notes,
    }
}
