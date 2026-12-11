import { useElapsed } from '@/components/ui/FetchingProgress/hooks/useElapsed'
import type { FetchingProgressProps } from '@/components/ui/FetchingProgress/types'
import { ProgressLine } from '@/components/ui/ProgressLine/ProgressLine'

/** The response's progress line for work whose size is not known, with the time waited. */
export function FetchingProgress({ label }: FetchingProgressProps) {
    const elapsed = useElapsed()

    return (
        <ProgressLine
            name={label}
            label={`${label} · ${elapsed}`}
            percent={null}
        />
    )
}
