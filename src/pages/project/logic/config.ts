export const FOLDER_PLACEHOLDER = '/Users/you/projects/my-api'

export const FOLDER_HINT =
    'The folder is read on the computer that runs Kynova. Only source files are read, and test and dependency folders are skipped. Kynova writes its files to docs/api in the project and ignores that folder in git on this machine only.'

export const NODE_BASE_URL = 'http://localhost:3000'

export const COMPILED_BASE_URL = 'http://localhost:8080'

/** Frameworks whose servers usually listen on 8080 rather than 3000. */
export const COMPILED_FRAMEWORKS = new Set(['Spring', 'Go', 'Rust'])

export const CHANGE_MARK = {
    added: 'A',
    changed: 'M',
    deleted: 'D',
}

export const SYNC_RESOLUTIONS = [
    {
        value: 'theirs',
        label: 'Use docs/api',
    },
    {
        value: 'mine',
        label: 'Keep database',
    },
] as const

export const SYNC_KEEP_BOTH = {
    value: 'both',
    label: 'Keep both',
} as const

export const PROJECT_ICON_SIZE = 14
