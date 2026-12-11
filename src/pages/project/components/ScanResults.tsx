import { Button, EmptyState, Field, Input, MethodLabel } from '@/components'
import type { ScanResultsProps } from '@/pages/project/types'

export function ScanResults({ dialog, onClose }: ScanResultsProps) {
    return (
        <form
            className="dialog-form"
            onSubmit={dialog.importRoutes}
        >
            <p className="scan-summary">
                {dialog.summary}

                {dialog.rows.length > 0 && (
                    <Button
                        variant="link"
                        onClick={dialog.toggleAll}
                    >
                        {dialog.isAllChosen ? 'Clear all' : 'Choose all'}
                    </Button>
                )}
            </p>

            {dialog.emptyNote && <EmptyState>{dialog.emptyNote}</EmptyState>}

            {dialog.rows.length > 0 && (
                <>
                    <Field label="Collection name">
                        <Input
                            value={dialog.name}
                            onValueChange={dialog.setName}
                        />
                    </Field>

                    <Field label="Base URL">
                        <Input
                            variant="code"
                            value={dialog.baseUrl}
                            spellCheck={false}
                            onValueChange={dialog.setBaseUrl}
                        />
                    </Field>

                    <label className="scan-option">
                        <Input
                            variant="plain"
                            type="checkbox"
                            checked={dialog.groupByResource}
                            onChange={dialog.toggleGrouping}
                        />
                        Put requests in a folder per resource
                    </label>

                    <label className="scan-option">
                        <Input
                            variant="plain"
                            type="checkbox"
                            checked={dialog.ruleComments}
                            onChange={dialog.toggleComments}
                        />
                        Write each field's rules as comments in the body
                    </label>

                    <ul
                        className="scan-list"
                        aria-label="Routes found"
                    >
                        {dialog.rows.map((row) => (
                            <li key={row.key}>
                                <label className="scan-row">
                                    <Input
                                        variant="plain"
                                        type="checkbox"
                                        checked={row.isChecked}
                                        onChange={() => dialog.toggle(row.key)}
                                    />

                                    <MethodLabel method={row.route.method} />

                                    <span className="scan-path">{row.route.path}</span>

                                    <span
                                        className="scan-file"
                                        title={row.where}
                                    >
                                        {row.where}
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {dialog.notes.map((note) => (
                <p
                    key={note}
                    className="scan-note"
                >
                    {note}
                </p>
            ))}

            <div className="dialog-actions">
                <Button onClick={dialog.startOver}>Scan another folder</Button>

                <Button onClick={onClose}>Cancel</Button>

                <Button
                    variant="primary"
                    submit
                    disabled={!dialog.canImport}
                >
                    {dialog.importText}
                </Button>
            </div>
        </form>
    )
}
