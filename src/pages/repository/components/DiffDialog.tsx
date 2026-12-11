import { CodeEditor, Dialog } from '@/components'
import { ignoreChange } from '@/pages/repository/logic/config'
import type { DiffDialogProps } from '@/pages/repository/types'

export function DiffDialog({ diff, onClose }: DiffDialogProps) {
    return (
        <Dialog
            wide
            title={diff.title}
            onClose={onClose}
        >
            <p className="git-note">
                Red lines are in the repository only, green lines in the workspace only.
            </p>

            <div className="git-diff">
                <CodeEditor
                    fill
                    readOnly
                    label={`Changes to ${diff.title}`}
                    language="yaml"
                    value={diff.text}
                    lineMarks={diff.marks}
                    onChange={ignoreChange}
                />
            </div>
        </Dialog>
    )
}
