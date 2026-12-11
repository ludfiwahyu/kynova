import { Button, Dialog, Select } from '@/components'
import { useSyncDialog } from '@/pages/project/hooks/useSyncDialog'

export function SyncDialog() {
    const sync = useSyncDialog()

    return (
        <Dialog
            title={sync.title}
            onClose={sync.close}
        >
            <div className="git-preview">
                {sync.incoming.length > 0 && (
                    <h3 className="git-heading">From docs/api into the database</h3>
                )}

                <ul className="git-list">
                    {sync.incoming.map((change) => (
                        <li
                            className="git-row"
                            key={change.key}
                        >
                            <span
                                className="git-mark"
                                data-type={change.type}
                            >
                                {change.mark}
                            </span>
                            <span className="git-name truncate">{change.name}</span>
                        </li>
                    ))}
                </ul>

                {sync.outgoing.length > 0 && (
                    <h3 className="git-heading">From the database into docs/api</h3>
                )}

                <ul className="git-list">
                    {sync.outgoing.map((change) => (
                        <li
                            className="git-row"
                            key={change.key}
                        >
                            <span
                                className="git-mark"
                                data-type={change.type}
                            >
                                {change.mark}
                            </span>
                            <span className="git-name truncate">{change.name}</span>
                        </li>
                    ))}
                </ul>

                {sync.conflicts.length > 0 && (
                    <h3 className="git-heading">Changed on both sides</h3>
                )}

                <ul className="git-list">
                    {sync.conflicts.map((change) => (
                        <li
                            className="git-row"
                            key={change.key}
                        >
                            <span className="git-name truncate">{change.name}</span>

                            <Select
                                label={change.label}
                                value={change.value}
                                options={change.options}
                                onChange={(value) => sync.resolve(change.key, value)}
                            />
                        </li>
                    ))}
                </ul>
            </div>

            <p className="git-note">
                Requests deleted in docs/api go to the Archive. Secret values stay in the database
                and are never written to docs/api.
            </p>

            <div className="git-line">
                <span className="grow" />

                <Button onClick={sync.close}>Cancel</Button>

                <Button
                    variant="primary"
                    disabled={sync.isBusy}
                    onClick={sync.apply}
                >
                    Sync
                </Button>
            </div>
        </Dialog>
    )
}
