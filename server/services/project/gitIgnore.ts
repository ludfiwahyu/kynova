import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** The repository's own directory for a `.git` entry: a folder, or a file pointing at one. */
async function gitDirectory(dotGit: string): Promise<string> {
    if ((await stat(dotGit)).isDirectory()) {
        return dotGit
    }

    const pointer = (await readFile(dotGit, 'utf8')).match(/^gitdir:\s*(.+)$/m)?.[1].trim()

    if (!pointer) {
        throw new Error('unreadable .git file')
    }

    const own = path.resolve(path.dirname(dotGit), pointer)

    // A worktree keeps `info/exclude` in the main repository.
    try {
        const common = (await readFile(path.join(own, 'commondir'), 'utf8')).trim()

        return path.resolve(own, common)
    } catch {
        return own
    }
}

/** The folder holding `.git`, from `folder` up, or null. */
async function repositoryRoot(folder: string): Promise<string | null> {
    for (let current = folder; ; current = path.dirname(current)) {
        try {
            await stat(path.join(current, '.git'))

            return current
        } catch {
            if (path.dirname(current) === current) {
                return null
            }
        }
    }
}

/**
 * Adds the docs folder to the repository's `info/exclude`: git ignores it on this machine
 * only, and nothing in the project's own files changes. Returns what was done, in words.
 */
export async function ignoreLocally(folder: string, docsPath: string): Promise<string> {
    const root = await repositoryRoot(folder)

    if (!root) {
        return 'Not inside a git repository, so nothing was ignored.'
    }

    const inside = path.relative(root, folder).split(path.sep).join('/')
    const pattern = `/${inside ? `${inside}/` : ''}${docsPath}/`

    try {
        const exclude = path.join(await gitDirectory(path.join(root, '.git')), 'info', 'exclude')
        const current = await readFile(exclude, 'utf8').catch(() => '')

        if (current.split(/\r?\n/).some((line) => line.trim() === pattern)) {
            return `${pattern} is already in .git/info/exclude.`
        }

        await mkdir(path.dirname(exclude), { recursive: true })
        await writeFile(
            exclude,
            `${current}${current && !current.endsWith('\n') ? '\n' : ''}${pattern}\n`,
        )

        return `${pattern} added to .git/info/exclude (this machine only).`
    } catch {
        return 'The git ignore file could not be written, so nothing was ignored.'
    }
}
