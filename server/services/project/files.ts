import { lstat, mkdir, opendir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { HttpError } from '#server/http/router.ts'
import { STATUS } from '#shared/http.ts'
import { PROJECT_DOCS_PATH, type ProjectFileChanges } from '#shared/project.ts'

const SAFE_PATH = /^(?:[\w-][\w.-]*\/){0,3}[\w-][\w.-]*\.json$/
const MAX_DOC_BYTES = 5 * 1024 * 1024
const MAX_DOC_FILES = 200

const refuse = (message: string) => new HttpError(STATUS.badRequest, message)

async function isSymbolicLink(target: string): Promise<boolean> {
    try {
        return (await lstat(target)).isSymbolicLink()
    } catch {
        return false
    }
}

/** `<project>/docs/api`, created when missing. Refuses a symbolic link on the way. */
export async function docsFolder(project: string): Promise<string> {
    let current = project

    for (const part of PROJECT_DOCS_PATH.split('/')) {
        current = path.join(current, part)

        if (await isSymbolicLink(current)) {
            throw refuse(
                `${PROJECT_DOCS_PATH} in the project is a symbolic link; Kynova will not write through it.`,
            )
        }
    }

    await mkdir(current, { recursive: true })

    return current
}

/** A file inside the docs folder, checked: `.json`, no dot segments, no symbolic links. */
async function docPath(docs: string, relative: string): Promise<string> {
    if (!SAFE_PATH.test(relative)) {
        throw refuse(`Kynova does not write "${relative}" in ${PROJECT_DOCS_PATH}.`)
    }

    let current = docs

    for (const part of relative.split('/')) {
        current = path.join(current, part)

        if (await isSymbolicLink(current)) {
            throw refuse(`"${relative}" in ${PROJECT_DOCS_PATH} is a symbolic link.`)
        }
    }

    return current
}

/** Every `.json` file in the docs folder, by path inside it. */
export async function readDocs(project: string): Promise<Record<string, string>> {
    const docs = await docsFolder(project)
    const files: Record<string, string> = {}

    async function visit(directory: string, depth: number): Promise<void> {
        for await (const entry of await opendir(directory)) {
            const full = path.join(directory, entry.name)
            const relative = path.relative(docs, full).split(path.sep).join('/')

            if (entry.isDirectory() && depth < 3 && !entry.name.startsWith('.')) {
                await visit(full, depth + 1)
            } else if (
                entry.isFile() &&
                SAFE_PATH.test(relative) &&
                Object.keys(files).length < MAX_DOC_FILES &&
                (await lstat(full)).size <= MAX_DOC_BYTES
            ) {
                files[relative] = await readFile(full, 'utf8')
            }
        }
    }

    await visit(docs, 0)

    return files
}

export async function writeDocs(project: string, changes: ProjectFileChanges): Promise<void> {
    const docs = await docsFolder(project)

    for (const [relative, text] of Object.entries(changes)) {
        const target = await docPath(docs, relative)

        if (text === null) {
            await rm(target, { force: true })
            continue
        }

        if (typeof text !== 'string' || text.length > MAX_DOC_BYTES) {
            throw refuse(`"${relative}" is too large.`)
        }

        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, text)
    }
}
