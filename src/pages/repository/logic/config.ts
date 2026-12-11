export const ICON_SIZE = 14

export const DEFAULT_BRANCH = 'main'

export const CHANGE_MARK = {
    added: 'A',
    changed: 'M',
    deleted: 'D',
}

export const RESOLUTIONS = [
    {
        value: 'theirs',
        label: 'Use repository',
    },
    {
        value: 'mine',
        label: 'Keep mine',
    },
] as const

export const KEEP_BOTH = {
    value: 'both',
    label: 'Keep both',
} as const

/** Fields that say where a document sits or who touched it, left out of a comparison view. */
export const HIDDEN_FIELDS = [
    'id',
    'parentId',
    'order',
    'keyOrder',
    'color',
    'savedBy',
    'savedAt',
    'sourceId',
]

export const NO_MERGE = ''

/** The diff editor is read-only. */
export const ignoreChange = () => {}
