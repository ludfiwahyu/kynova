import { type FormEvent, useEffect, useMemo, useState } from 'react'

import { confirm } from '@/components'
import { NO_MERGE } from '@/pages/repository/logic/config'
import { toChangeRows, toCommitRows, toDiff } from '@/pages/repository/logic/mappers'
import type { ChangeRow, DiffText } from '@/pages/repository/types'
import {
    commitChanges,
    discardChanges,
    fetchRepository,
    previewMerge,
    pullRepository,
    pushRepository,
    refreshRepository,
    switchBranch,
    useCanEdit,
    useRepository,
    useWorkspace,
    workspaceSnapshot,
} from '@/stores'
import { compare, pullRequestUrl } from '@/utils'

export function useSourceControl() {
    const { state, base, head, preview, busy, error, message } = useRepository()
    const items = useWorkspace((workspace) => workspace.items)
    const environments = useWorkspace((workspace) => workspace.environments)
    const canEdit = useCanEdit()
    const [text, setText] = useState('')
    const [toggled, setToggled] = useState<Set<string>>(new Set())
    const [diff, setDiff] = useState<DiffText | null>(null)
    const [isNaming, setIsNaming] = useState(false)

    // Someone else may have committed since this was last open.
    useEffect(() => {
        void refreshRepository()
    }, [])

    const local = useMemo(
        () => workspaceSnapshot(head.paths),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- it reads items and environments
        [head, items, environments],
    )
    const comparison = useMemo(() => compare(base, local, head), [base, local, head])
    const rows = toChangeRows(comparison.outgoing, head, local, toggled)
    const chosen = rows.filter((row) => row.isChecked).flatMap((row) => row.keys)

    const link = state?.link
    const isBusy = Boolean(busy)
    const mustPull = Boolean(state && state.base !== state.head)
    const canWrite = canEdit && !isBusy
    const hasChanges = comparison.outgoing.length > 0

    function toggle(row: ChangeRow) {
        const next = new Set(toggled)
        const key = row.keys[0]

        if (!next.delete(key)) {
            next.add(key)
        }

        setToggled(next)
    }

    function openDiff(row: ChangeRow) {
        setDiff(toDiff(row, head, local))
    }

    function closeDiff() {
        setDiff(null)
    }

    async function discard(row: ChangeRow) {
        const isConfirmed = await confirm({
            title: 'Discard changes',
            message: `“${row.label}” goes back to how the repository has it. Something only you have is removed (requests and collections go to the Archive).`,
            action: 'Discard',
        })

        if (isConfirmed) {
            discardChanges(row.keys)
        }
    }

    async function commit(event: FormEvent) {
        event.preventDefault()

        if (await commitChanges(chosen, text.trim())) {
            setText('')
            setToggled(new Set())
        }
    }

    async function createBranch(name: string) {
        setIsNaming(false)
        await switchBranch(name.trim(), true)
    }

    function chooseBranch(name: string) {
        void switchBranch(name, false)
    }

    function merge(name: string) {
        if (name !== NO_MERGE) {
            void previewMerge(name)
        }
    }

    const branches = link ? [...new Set([link.branch, ...(state?.branches ?? [])])] : []

    return {
        link,
        isFetching: busy === 'fetch',
        error,
        message,
        preview,
        diff,
        openDiff,
        closeDiff,
        rows,
        toggle,
        discard: (row: ChangeRow) => void discard(row),
        text,
        setText,
        commit,
        isNaming,
        askBranchName: () => setIsNaming(true),
        cancelBranchName: () => setIsNaming(false),
        createBranch,
        chooseBranch,
        merge,
        fetch: () => void fetchRepository(),
        pull: () => void pullRepository(),
        push: () => void pushRepository(),
        location: link ? `${link.url.replace(/^https?:\/\//, '')} · /${link.folder}` : '',
        counts: state ? `${state.ahead} to push · ${state.behind} to pull` : '',
        changesTitle: `Changes (${rows.length})`,
        commits: toCommitRows(state?.log ?? []),
        branchOptions: branches.map((name) => ({
            value: name,
            label: name,
        })),
        mergeOptions: [
            {
                value: NO_MERGE,
                label: 'Merge a branch into this one…',
            },
            ...branches
                .filter((name) => name !== link?.branch)
                .map((name) => ({
                    value: name,
                    label: name,
                })),
        ],
        pullRequest: link ? pullRequestUrl(link.url, link.branch, link.defaultBranch) : null,
        pullRequestLabel: `Open pull request into ${link?.defaultBranch}`,
        canWrite,
        canPush: canWrite && (state?.ahead ?? 0) > 0,
        canMerge: canWrite && !hasChanges && !mustPull,
        canCommit: canWrite && !mustPull && chosen.length > 0 && text.trim().length > 0,
        mustPull,
        isEmpty: rows.length === 0,
    }
}
