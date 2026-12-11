import path from 'node:path'

import type { ScannedRoute, ScanResult } from '#shared/scan.ts'

import { MAX_ROUTES } from './config.ts'
import { extractGo } from './go.ts'
import { extractJava } from './java.ts'
import { extractNode } from './node.ts'
import { extractRust } from './rust.ts'
import type { Extraction, SourceFile } from './types.ts'
import { readSources } from './walk.ts'

const EXTRACTORS: ((files: SourceFile[]) => Extraction)[] = [
    extractNode,
    extractJava,
    extractGo,
    extractRust,
]

/** Finds the endpoints in already-read files: duplicates removed, ordered by path then method. */
export function findRoutes(
    files: SourceFile[],
): Pick<ScanResult, 'routes' | 'frameworks' | 'notes'> {
    const seen = new Set<string>()
    const routes: ScannedRoute[] = []
    const notes: string[] = []

    for (const extract of EXTRACTORS) {
        const found = extract(files)

        notes.push(...found.notes)

        for (const route of found.routes) {
            const key = `${route.method} ${route.path}`

            if (!seen.has(key)) {
                seen.add(key)
                routes.push(route)
            }
        }
    }

    routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))

    return {
        routes: routes.slice(0, MAX_ROUTES),
        frameworks: [...new Set(routes.map((route) => route.framework))],
        notes,
    }
}

/** Reads a project folder on this machine and lists the endpoints its source code serves. */
export async function scanProject(folder: string): Promise<ScanResult> {
    const { root, files, isTruncated } = await readSources(folder)
    const found = findRoutes(files)

    if (isTruncated) {
        found.notes.push('The folder is large; only the first files were read.')
    }

    return {
        name: path.basename(root) || 'Project',
        filesRead: files.length,
        ...found,
    }
}
