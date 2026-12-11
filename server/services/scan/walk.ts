import { opendir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import { HttpError } from '#server/http/router.ts'
import { STATUS } from '#shared/http.ts'

import {
    MAX_DEPTH,
    MAX_FILE_BYTES,
    MAX_FILES,
    SKIPPED_DIRECTORIES,
    SOURCE_EXTENSIONS,
    TEST_FILE,
} from './config.ts'
import type { SourceFile } from './types.ts'

export interface Sources {
    root: string
    files: SourceFile[]
    isTruncated: boolean
}

/** Checks the folder the person typed and returns its real path. */
export async function openRoot(input: string): Promise<string> {
    const typed = input.trim().replace(/^~(?=$|[\\/])/, homedir())

    if (!typed || !path.isAbsolute(typed)) {
        throw new HttpError(
            STATUS.badRequest,
            'Enter the full path of a folder, such as /Users/you/project.',
        )
    }

    try {
        const real = await realpath(typed)

        if (!(await stat(real)).isDirectory()) {
            throw new Error('not a folder')
        }

        return real
    } catch {
        throw new HttpError(STATUS.badRequest, 'That folder cannot be read on the server.')
    }
}

/**
 * Reads the source files under a folder: only known source extensions, no symbolic links,
 * no dependency or build folders, no test files, and capped in count and size.
 */
export async function readSources(input: string): Promise<Sources> {
    const root = await openRoot(input)
    const files: SourceFile[] = []
    let isTruncated = false

    async function visit(directory: string, depth: number): Promise<void> {
        for await (const entry of await opendir(directory)) {
            if (files.length >= MAX_FILES) {
                isTruncated = true

                return
            }

            const full = path.join(directory, entry.name)
            const relative = path.relative(root, full).split(path.sep).join('/')

            if (entry.isSymbolicLink()) {
                continue
            }

            if (entry.isDirectory()) {
                if (depth < MAX_DEPTH && !SKIPPED_DIRECTORIES.has(entry.name)) {
                    await visit(full, depth + 1)
                }

                continue
            }

            if (!entry.isFile() || !SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
                continue
            }

            const isProperties = entry.name.endsWith('.properties')

            if (isProperties ? !/^application/.test(entry.name) : TEST_FILE.test(relative)) {
                continue
            }

            if ((await stat(full)).size > MAX_FILE_BYTES) {
                continue
            }

            files.push({
                path: relative,
                text: await readFile(full, 'utf8'),
            })
        }
    }

    await visit(root, 0)

    return {
        root,
        files,
        isTruncated,
    }
}
