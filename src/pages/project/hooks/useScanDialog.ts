import type { FormEvent } from 'react'
import { useState } from 'react'

import { defaultBaseUrl, routeKey } from '@/pages/project/logic/helpers'
import { importLabel, noRoutesText, summaryText, toRouteRows } from '@/pages/project/logic/mappers'
import type { ScanDialogProps } from '@/pages/project/types'
import { api } from '@/services'
import { expand, linkProject, openTab, saveItems, useWorkspace, useWorkspaceId } from '@/stores'
import { buildProjectItems, nextOrder } from '@/utils'
import type { ScanResult } from '#shared/scan.ts'

export function useScanDialog({ onClose }: ScanDialogProps) {
    const workspaceId = useWorkspaceId()
    const items = useWorkspace((state) => state.items)

    const [folder, setFolder] = useState('')
    const [result, setResult] = useState<ScanResult | null>(null)
    const [chosen, setChosen] = useState<Set<string>>(new Set())
    const [name, setName] = useState('')
    const [baseUrl, setBaseUrl] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [isScanning, setIsScanning] = useState(false)
    const [groupByResource, setGroupByResource] = useState(true)
    const [ruleComments, setRuleComments] = useState(true)

    const rows = result ? toRouteRows(result, chosen) : []
    const isAllChosen = result !== null && chosen.size === result.routes.length

    async function scan(event: FormEvent) {
        event.preventDefault()
        setIsScanning(true)
        setError(null)

        try {
            const found = await api.scanProject(workspaceId, folder)

            setResult(found)
            setChosen(new Set(found.routes.map(routeKey)))
            setName(found.name)
            setBaseUrl(defaultBaseUrl(found.frameworks))
        } catch (failure) {
            setError((failure as Error).message)
        }

        setIsScanning(false)
    }

    function toggle(key: string) {
        const next = new Set(chosen)

        if (!next.delete(key)) {
            next.add(key)
        }

        setChosen(next)
    }

    function toggleAll() {
        setChosen(new Set(isAllChosen || !result ? [] : result.routes.map(routeKey)))
    }

    function startOver() {
        setResult(null)
        setError(null)
    }

    function importRoutes(event: FormEvent) {
        event.preventDefault()

        if (!result) {
            return
        }

        const routes = result.routes.filter((route) => chosen.has(routeKey(route)))
        const options = {
            groupByResource,
            ruleComments,
        }
        const created = buildProjectItems(
            name.trim(),
            routes,
            baseUrl.trim(),
            nextOrder(items, null),
            options,
        )

        saveItems(created)
        expand(created[0].id)
        openTab({
            kind: 'item',
            id: created[0].id,
        })
        onClose()
        void linkProject({
            folder,
            collectionId: created[0].id,
            options,
            lastScan: result.routes,
        })
    }

    return {
        folder,
        result,
        name,
        baseUrl,
        error,
        isScanning,
        rows,
        isAllChosen,
        summary: result ? summaryText(result) : '',
        emptyNote: result ? noRoutesText(result) : null,
        notes: result?.notes ?? [],
        importText: importLabel(chosen.size),
        canScan: !isScanning && folder.trim() !== '',
        canImport: chosen.size > 0 && name.trim() !== '' && baseUrl.trim() !== '',
        groupByResource,
        ruleComments,
        toggleGrouping: () => setGroupByResource(!groupByResource),
        toggleComments: () => setRuleComments(!ruleComments),
        setFolder,
        setName,
        setBaseUrl,
        scan,
        toggle,
        toggleAll,
        startOver,
        importRoutes,
    }
}
