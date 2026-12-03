import { HardDrive } from 'lucide-react'

import { Button, Dialog, Tabs } from '@/components'
import { useConnectionButton } from '@/layouts/Workbench/hooks/useConnectionButton'
import { CONNECTION_TABS, STATUS_ICON_SIZE } from '@/layouts/Workbench/logic/config'
import { DatabaseSettings } from '@/pages/database'
import { RepositorySettings } from '@/pages/repository'

export function ConnectionButton() {
    const connection = useConnectionButton()

    if (!connection.current) {
        return null
    }

    return (
        <div className="db-status-group">
            <Button
                variant="plain"
                className="topbar-ghost db-status"
                data-kind={connection.current.kind}
                icon={<HardDrive size={STATUS_ICON_SIZE} />}
                aria-label={connection.label}
                title={connection.title}
                onClick={connection.open}
            >
                <span className="db-status-text truncate">{connection.summary}</span>
            </Button>

            {connection.isOpen && (
                <Dialog
                    title="Connection"
                    onClose={connection.close}
                >
                    <Tabs
                        label="Connection"
                        tabs={CONNECTION_TABS}
                        active={connection.tab}
                        onChange={connection.setTab}
                    />

                    {connection.tab === 'database' ? (
                        <DatabaseSettings
                            current={connection.current}
                            onSwitched={connection.close}
                        />
                    ) : (
                        <RepositorySettings onDone={connection.close} />
                    )}
                </Dialog>
            )}
        </div>
    )
}
