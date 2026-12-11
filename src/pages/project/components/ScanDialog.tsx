import { Button, Dialog, Field, FormError, Input } from '@/components'
import { ScanResults } from '@/pages/project/components/ScanResults'
import { useScanDialog } from '@/pages/project/hooks/useScanDialog'
import { FOLDER_HINT, FOLDER_PLACEHOLDER } from '@/pages/project/logic/config'
import type { ScanDialogProps } from '@/pages/project/types'

export function ScanDialog(props: ScanDialogProps) {
    const { onClose } = props
    const dialog = useScanDialog(props)

    return (
        <Dialog
            title="Link a project"
            onClose={onClose}
        >
            {dialog.result ? (
                <ScanResults
                    dialog={dialog}
                    onClose={onClose}
                />
            ) : (
                <form
                    className="dialog-form"
                    onSubmit={dialog.scan}
                >
                    <Field label="Project folder">
                        <Input
                            variant="code"
                            value={dialog.folder}
                            placeholder={FOLDER_PLACEHOLDER}
                            autoFocus
                            spellCheck={false}
                            onValueChange={dialog.setFolder}
                        />
                    </Field>

                    <p className="scan-note">{FOLDER_HINT}</p>

                    {dialog.error && <FormError>{dialog.error}</FormError>}

                    <div className="dialog-actions">
                        <Button onClick={onClose}>Cancel</Button>

                        <Button
                            variant="primary"
                            submit
                            disabled={!dialog.canScan}
                        >
                            {dialog.isScanning ? 'Scanning…' : 'Scan'}
                        </Button>
                    </div>
                </form>
            )}
        </Dialog>
    )
}
