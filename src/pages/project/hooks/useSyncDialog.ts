import { useState } from 'react'

import { CHANGE_MARK, SYNC_KEEP_BOTH, SYNC_RESOLUTIONS } from '@/pages/project/logic/config'
import { applySync, closeSyncPreview, type Resolution, useProjects } from '@/stores'
import type { Change } from '@/utils/repository/compare'

const toRow = (change: Change) => ({
    key: change.key,
    name: change.name,
    type: change.type,
    mark: CHANGE_MARK[change.type],
})

export function useSyncDialog() {
    const preview = useProjects((state) => state.syncPreview)!
    const busy = useProjects((state) => state.busy)
    const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
    const { incoming, outgoing, conflicts } = preview.comparison

    return {
        title: `Sync ${preview.collectionName} with docs/api`,
        incoming: incoming.map(toRow),
        outgoing: outgoing.map(toRow),
        conflicts: conflicts.map((change) => ({
            key: change.key,
            name: change.name,
            label: `What to do with ${change.name}`,
            value: resolutions[change.key] ?? 'mine',
            options: change.isRequest
                ? [...SYNC_RESOLUTIONS, SYNC_KEEP_BOTH]
                : [...SYNC_RESOLUTIONS],
        })),
        resolve: (key: string, value: Resolution) =>
            setResolutions({
                ...resolutions,
                [key]: value,
            }),
        isBusy: Boolean(busy),
        apply: () => void applySync(resolutions),
        close: closeSyncPreview,
    }
}
