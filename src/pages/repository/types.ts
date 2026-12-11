import type { LineMark } from '@/components'
import type { ChangeType } from '@/utils'

export interface ChangeRow {
    /** The change keys this row stands for: one, or everything in a new collection. */
    keys: string[]
    label: string
    type: ChangeType
    mark: string
    isChecked: boolean
    checkLabel: string
}

export interface CommitRow {
    id: string
    message: string
    detail: string
}

export interface DiffText {
    title: string
    text: string
    /** One per line of `text`. */
    marks: LineMark[]
}

export interface ChangeRowsProps {
    rows: ChangeRow[]
    disabled: boolean
    onToggle: (row: ChangeRow) => void
    onOpen: (row: ChangeRow) => void
    onDiscard: (row: ChangeRow) => void
}

export interface DiffDialogProps {
    diff: DiffText
    onClose: () => void
}

export interface RepositorySettingsProps {
    onDone: () => void
}
