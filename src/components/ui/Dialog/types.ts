import type { ReactNode } from 'react'

export interface DialogProps {
    title: string
    onClose: () => void
    /** For content that needs the room, such as a diff. */
    wide?: boolean
    children: ReactNode
}
