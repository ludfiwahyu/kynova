import { useState } from 'react'

import { choose } from '@/components'
import { CHANGE_MARK, KEEP_BOTH, RESOLUTIONS } from '@/pages/repository/logic/config'
import {
    applyPreview,
    closePreview,
    differences,
    previewSameNames,
    type Resolution,
    type SameName,
    type SameNameAnswer,
    useRepository,
} from '@/stores'
import type { Change } from '@/utils'

export function usePullDialog() {
    const preview = useRepository((state) => state.preview)!
    const busy = useRepository((state) => state.busy)
    const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
    const { incoming, conflicts } = preview.comparison
    const kept = preview.kind === 'pull' ? differences(preview.comparison) : []
    const taken = kept.filter((change) => (resolutions[change.key] ?? 'mine') !== 'mine')
    const count = incoming.length + conflicts.length + taken.length

    function resolve(key: string, value: Resolution) {
        setResolutions({
            ...resolutions,
            [key]: value,
        })
    }

    /** Asks about every same-named collection or environment before anything changes. */
    async function apply() {
        const answers: [SameName, SameNameAnswer][] = []

        for (const same of previewSameNames()) {
            const answer = await choose({
                title: 'Name already used',
                message: `“${same.name}” is already in this workspace and is not the one in the repository. Replace removes the current one (a collection goes to the Archive).`,
                action: 'Replace',
                alternative: 'Make a copy',
            })

            if (answer === 'cancel') {
                return
            }

            answers.push([same, answer === 'action' ? 'replace' : 'copy'])
        }

        await applyPreview(resolutions, answers)
    }

    function toChoice(change: Change) {
        const canKeepBoth = change.isRequest && change.type !== 'deleted'

        return {
            key: change.key,
            name: change.name,
            label: `What to do with ${change.name}`,
            value: resolutions[change.key] ?? 'mine',
            options: canKeepBoth ? [...RESOLUTIONS, KEEP_BOTH] : [...RESOLUTIONS],
        }
    }

    return {
        title: preview.kind === 'pull' ? `Pull from ${preview.from}` : `Merge ${preview.from}`,
        incoming: incoming.map((change) => ({
            key: change.key,
            name: change.name,
            type: change.type,
            mark: CHANGE_MARK[change.type],
        })),
        groups: [
            {
                title: 'Changed both here and in the repository',
                rows: conflicts.map(toChoice),
            },
            {
                title: 'Yours differ from the repository',
                rows: kept.map(toChoice),
            },
        ].filter((group) => group.rows.length > 0),
        resolve,
        apply: () => void apply(),
        close: closePreview,
        applyLabel: count === 0 ? 'Keep mine' : `Apply ${count} change${count === 1 ? '' : 's'}`,
        isBusy: Boolean(busy),
        hasNothing: incoming.length + conflicts.length + kept.length === 0,
    }
}
