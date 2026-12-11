import { useState } from 'react'

import { countLabel } from '@/pages/project/logic/mappers'
import { applyFetch, closeFetchPreview, useProjects } from '@/stores'

function flipped(set: Set<string>, id: string): Set<string> {
    const next = new Set(set)

    if (!next.delete(id)) {
        next.add(id)
    }

    return next
}

export function useFetchDialog() {
    const preview = useProjects((state) => state.fetchPreview)!
    const busy = useProjects((state) => state.busy)
    const link = useProjects((state) =>
        state.links.find((candidate) => candidate.id === preview.linkId),
    )
    const { added, updated, edited, gone } = preview.plan
    const [takeEdited, setTakeEdited] = useState<Set<string>>(new Set())
    const [archiveGone, setArchiveGone] = useState<Set<string>>(new Set())
    const [groupByResource, setGroupByResource] = useState(link?.options.groupByResource ?? true)

    return {
        added: added.map((route) => ({
            key: `${route.method} ${route.path}`,
            method: route.method,
            path: route.path,
        })),
        updated: updated.map((change) => ({
            id: change.id,
            name: change.name,
            parts: change.parts.join(', '),
        })),
        edited: edited.map((change) => ({
            id: change.id,
            name: change.name,
            parts: change.parts.join(', '),
            isChecked: takeEdited.has(change.id),
        })),
        gone: gone.map((item) => ({
            ...item,
            isChecked: archiveGone.has(item.id),
        })),
        addedTitle: countLabel(added.length, 'new route', 'new routes'),
        updatedTitle: countLabel(updated.length, 'request updated', 'requests updated'),
        editedTitle: countLabel(edited.length, 'request you changed', 'requests you changed'),
        goneTitle: countLabel(
            gone.length,
            'request no longer in the code',
            'requests no longer in the code',
        ),
        groupByResource,
        isBusy: Boolean(busy),
        toggleGrouping: () => setGroupByResource(!groupByResource),
        toggleEdited: (id: string) => setTakeEdited(flipped(takeEdited, id)),
        toggleGone: (id: string) => setArchiveGone(flipped(archiveGone, id)),
        apply: () =>
            void applyFetch({
                takeEdited,
                archiveGone,
                groupByResource,
            }),
        close: closeFetchPreview,
    }
}
