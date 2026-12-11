import { Button, Dialog, Select } from '@/components'
import { usePullDialog } from '@/pages/repository/hooks/usePullDialog'

export function PullDialog() {
    const pull = usePullDialog()

    return (
        <Dialog
            title={pull.title}
            onClose={pull.close}
        >
            <div className="git-preview">
                <ul className="git-list">
                    {pull.incoming.map((change) => (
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

                {pull.groups.map((group) => (
                    <section key={group.title}>
                        <h3 className="git-heading">{group.title}</h3>

                        <ul className="git-list">
                            {group.rows.map((change) => (
                                <li
                                    className="git-row"
                                    key={change.key}
                                >
                                    <span className="git-name truncate">{change.name}</span>

                                    <Select
                                        label={change.label}
                                        value={change.value}
                                        options={change.options}
                                        onChange={(value) => pull.resolve(change.key, value)}
                                    />
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}

                {pull.hasNothing && <p className="muted">There are no changes to bring in.</p>}
            </div>

            <p className="git-note">
                Deleted requests go to the Archive. Secret values already here are kept.
            </p>

            <div className="git-line">
                <span className="grow" />

                <Button onClick={pull.close}>Cancel</Button>

                <Button
                    variant="primary"
                    disabled={pull.isBusy}
                    onClick={pull.apply}
                >
                    {pull.applyLabel}
                </Button>
            </div>
        </Dialog>
    )
}
