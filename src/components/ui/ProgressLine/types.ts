export interface ProgressLineProps {
    /** What is progressing, for screen readers. */
    name: string
    /** The text under the line. */
    label: string
    /** 0 to 100, or null while the size is not known: the line then sweeps. */
    percent: number | null
}
