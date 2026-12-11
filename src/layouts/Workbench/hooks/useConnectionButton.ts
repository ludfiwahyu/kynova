import { useEffect, useState } from 'react'

import type { ConnectionTab } from '@/layouts/Workbench/types'
import { databaseSummary } from '@/pages/database'
import { loadProjects, loadRepository, useDatabase, useRepository, useWorkspaceId } from '@/stores'

export function useConnectionButton() {
    const current = useDatabase((state) => state.current)
    const workspaceId = useWorkspaceId()
    const link = useRepository((state) => state.state?.link)
    const [isOpen, setIsOpen] = useState(false)
    const [tab, setTab] = useState<ConnectionTab>('database')

    useEffect(() => {
        if (workspaceId) {
            void loadRepository(workspaceId)
            void loadProjects(workspaceId)
        }
    }, [workspaceId])

    const database = current ? databaseSummary(current) : ''
    const summary = link ? `${database} · ${link.branch}` : database
    const repository = link ? `Repository: ${link.url}, branch ${link.branch}` : 'No repository'

    function open() {
        setIsOpen(true)
    }

    function close() {
        setIsOpen(false)
    }

    return {
        current,
        isOpen,
        tab,
        setTab,
        open,
        close,
        summary,
        label: `Connection: ${summary}. Open connection settings`,
        title: current ? `${current.label}: ${current.detail} · ${repository}` : '',
    }
}
