import type { ScannedRoute } from './scan.ts'

/** The folder inside a linked project that holds its Kynova files. */
export const PROJECT_DOCS_PATH = 'docs/api'

export interface ProjectOptions {
    /** New routes found by a fetch go into one folder per resource. */
    groupByResource: boolean
    /** Generated bodies carry each field's rules as `//` lines (taken out when sent). */
    ruleComments: boolean
}

/**
 * A backend project on the server's machine, linked to one collection. Kept in the docs
 * table of the workspace, never synced: the folder only means something on this machine.
 */
export interface ProjectLink {
    id: string
    collectionId: string
    /** The project's folder, absolute, on the machine that runs the server. */
    folder: string
    options: ProjectOptions
    /** The `docs/api` files as of the last sync, by path inside it: the base of a three-way sync. */
    base: Record<string, string>
    /** The routes as of the last fetch, to tell generated text from what people changed. */
    lastScan: ScannedRoute[] | null
    /** The git ignore file the docs folder was added to, or why none was. */
    ignore: string
    linkedAt: number
    syncedAt: number | null
    fetchedAt: number | null
}

/** Paths inside `docs/api` to file text; `null` deletes a file. */
export type ProjectFileChanges = Record<string, string | null>
