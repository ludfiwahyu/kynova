import type { ScannedRoute } from '#shared/scan.ts'

export interface SourceFile {
    /** Relative to the scanned folder, with `/` separators. */
    path: string
    text: string
}

export interface Extraction {
    routes: ScannedRoute[]
    notes: string[]
}
