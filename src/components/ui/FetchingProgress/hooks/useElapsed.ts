import { useEffect, useState } from 'react'

import { PROGRESS_TICK_MS } from '@/constants'
import { formatDuration } from '@/utils'

/** How long since the caller appeared, kept up to date. */
export function useElapsed(): string {
    const [startedAt] = useState(Date.now)
    const [now, setNow] = useState(startedAt)

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), PROGRESS_TICK_MS)

        return () => clearInterval(timer)
    }, [])

    return formatDuration(now - startedAt)
}
