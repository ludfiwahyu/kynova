import { ProgressLine } from '@/components'
import { useSendingProgress } from '@/pages/request/hooks/useSendingProgress'
import type { SendingProgressProps } from '@/pages/request/types'

export function SendingProgress(props: SendingProgressProps) {
    const sending = useSendingProgress(props)

    return (
        <div className="px-4 pt-2">
            <ProgressLine
                name="Response progress"
                label={sending.label}
                percent={sending.percent}
            />
        </div>
    )
}
