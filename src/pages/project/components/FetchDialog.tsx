import { Button, Dialog, Input, MethodLabel } from '@/components'
import { useFetchDialog } from '@/pages/project/hooks/useFetchDialog'

export function FetchDialog() {
    const fetch = useFetchDialog()

    return (
        <Dialog
            title="Fetch from code"
            onClose={fetch.close}
        >
            <div className="git-preview">
                {fetch.added.length > 0 && <h3 className="git-heading">{fetch.addedTitle}</h3>}

                <ul className="git-list">
                    {fetch.added.map((route) => (
                        <li
                            className="git-row"
                            key={route.key}
                        >
                            <MethodLabel method={route.method} />
                            <span className="git-name truncate">{route.path}</span>
                        </li>
                    ))}
                </ul>

                {fetch.added.length > 0 && (
                    <label className="scan-option">
                        <Input
                            variant="plain"
                            type="checkbox"
                            checked={fetch.groupByResource}
                            onChange={fetch.toggleGrouping}
                        />
                        Put new routes in a folder per resource
                    </label>
                )}

                {fetch.updated.length > 0 && <h3 className="git-heading">{fetch.updatedTitle}</h3>}

                <ul className="git-list">
                    {fetch.updated.map((change) => (
                        <li
                            className="git-row"
                            key={change.id}
                        >
                            <span className="git-name truncate">{change.name}</span>
                            <span className="scan-file">{change.parts}</span>
                        </li>
                    ))}
                </ul>

                {fetch.edited.length > 0 && <h3 className="git-heading">{fetch.editedTitle}</h3>}

                {fetch.edited.length > 0 && (
                    <p className="git-note">
                        The code changed these too. Tick one to replace your version with the new
                        one.
                    </p>
                )}

                <ul className="git-list">
                    {fetch.edited.map((change) => (
                        <li key={change.id}>
                            <label className="git-row">
                                <Input
                                    variant="plain"
                                    type="checkbox"
                                    checked={change.isChecked}
                                    onChange={() => fetch.toggleEdited(change.id)}
                                />
                                <span className="git-name truncate">{change.name}</span>
                                <span className="scan-file">{change.parts}</span>
                            </label>
                        </li>
                    ))}
                </ul>

                {fetch.gone.length > 0 && <h3 className="git-heading">{fetch.goneTitle}</h3>}

                {fetch.gone.length > 0 && (
                    <p className="git-note">Kept unless ticked; ticked ones go to the Archive.</p>
                )}

                <ul className="git-list">
                    {fetch.gone.map((item) => (
                        <li key={item.id}>
                            <label className="git-row">
                                <Input
                                    variant="plain"
                                    type="checkbox"
                                    checked={item.isChecked}
                                    onChange={() => fetch.toggleGone(item.id)}
                                />
                                <span className="git-name truncate">{item.name}</span>
                            </label>
                        </li>
                    ))}
                </ul>
            </div>

            <div className="git-line">
                <span className="grow" />

                <Button onClick={fetch.close}>Cancel</Button>

                <Button
                    variant="primary"
                    disabled={fetch.isBusy}
                    onClick={fetch.apply}
                >
                    Apply
                </Button>
            </div>
        </Dialog>
    )
}
