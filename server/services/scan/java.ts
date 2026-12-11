import type { ScannedRoute } from '#shared/scan.ts'

import { collectJavaTypes, dtoFields, requestBodyType } from './javaFields.ts'
import { joinPaths } from './paths.ts'
import { blankComments, closeOf, lineOf, splitArguments } from './text.ts'
import type { Extraction, SourceFile } from './types.ts'

const MAPPING = /@(Get|Post|Put|Delete|Patch|Request)Mapping\b/g
const CLASS_AHEAD =
    /\s*(?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*|(?:public|private|protected|final|abstract|static|sealed)\s+)*(?:class|interface|record)\b/y
const CONTEXT_PATH =
    /^\s*(?:server\.servlet\.context-path|spring\.mvc\.servlet\.path)\s*[=:]\s*(\S+)/m

/** Every string literal in the argument that names the path: `value`, `path`, or the first argument. */
function pathsIn(args: string[]): string[] {
    const named = args.find((arg) => /^(?:value|path)\s*=/.test(arg))
    const source = named
        ? named.replace(/^\w+\s*=\s*/, '')
        : args.find((arg) => !/^\w+\s*=/.test(arg))

    return [...(source ?? '').matchAll(/"([^"]*)"/g)].map((match) => match[1])
}

function httpMethods(kind: string, args: string[]): string[] {
    if (kind !== 'Request') {
        return [kind.toUpperCase()]
    }

    const declared = args.find((arg) => /^method\s*=/.test(arg))
    const methods = [
        ...(declared ?? '').matchAll(/RequestMethod\.(\w+)|\b(GET|POST|PUT|PATCH|DELETE)\b/g),
    ]

    return methods.length > 0 ? methods.map((match) => match[1] ?? match[2]) : ['GET']
}

/** Spring MVC and WebFlux: `@RequestMapping` on a class, `@GetMapping` and friends on its methods. */
export function extractJava(sources: SourceFile[]): Extraction {
    const routes: ScannedRoute[] = []
    const notes: string[] = []
    const files = sources
        .filter((file) => file.path.endsWith('.java') && !file.path.includes('/src/test/'))
        .map((file) => ({
            path: file.path,
            text: blankComments(file.text, '"\''),
        }))
    const types = collectJavaTypes(files)
    const contextPath = sources
        .filter((file) => /(^|\/)application[\w-]*\.properties$/.test(file.path))
        .map((file) => file.text.match(CONTEXT_PATH)?.[1])
        .find(Boolean)

    for (const file of files) {
        if (file.path.includes('/src/test/') || !file.text.includes('Mapping')) {
            continue
        }

        const { text } = file

        if (text.includes('@FeignClient')) {
            continue
        }

        let classPaths = ['']

        for (const match of text.matchAll(MAPPING)) {
            const open = match.index + match[0].length
            const hasArguments = text[open] === '('
            const args = hasArguments ? splitArguments(text, open) : []
            const end = hasArguments ? closeOf(text, open) : open

            CLASS_AHEAD.lastIndex = end

            if (CLASS_AHEAD.test(text)) {
                classPaths = pathsIn(args).length > 0 ? pathsIn(args) : ['']
                continue
            }

            const own = pathsIn(args)
            const bodyType = requestBodyType(text, end)
            const body = bodyType ? dtoFields(types, bodyType) : undefined

            for (const classPath of classPaths) {
                for (const method of httpMethods(match[1], args)) {
                    for (const methodPath of own.length > 0 ? own : ['']) {
                        routes.push({
                            method,
                            path: joinPaths(contextPath ?? '', classPath, methodPath),
                            file: file.path,
                            line: lineOf(text, match.index),
                            framework: 'Spring',
                            ...(body?.length ? { body } : {}),
                        })
                    }
                }
            }
        }
    }

    if (routes.length > 0) {
        notes.push('Spring routes are read from annotations; JAX-RS (`@Path`) is not read.')
    }

    return {
        routes,
        notes,
    }
}
