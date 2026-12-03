import { DatabasePicker } from '@/pages/database/components/DatabasePicker'
import type { DatabaseSettingsProps } from '@/pages/database/types'

export function DatabaseSettings({ current, onSwitched }: DatabaseSettingsProps) {
    return (
        <div className="contents">
            <p className="db-intro">
                In use: <strong>{current.label}</strong> ({current.detail}). Switching signs you
                out: your account and workspaces belong to each database, and stay in it.
            </p>

            <DatabasePicker onSwitched={onSwitched} />
        </div>
    )
}
