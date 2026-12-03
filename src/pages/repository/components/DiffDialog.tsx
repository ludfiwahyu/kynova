import { Dialog } from '@/components'
import type { DiffDialogProps } from '@/pages/repository/types'

export function DiffDialog({ diff, onClose }: DiffDialogProps) {
    return (
        <Dialog
            title={diff.title}
            onClose={onClose}
        >
            <div className="git-diff">
                <section>
                    <h3 className="git-heading">In the repository</h3>
                    <pre>{diff.before}</pre>
                </section>

                <section>
                    <h3 className="git-heading">In the workspace</h3>
                    <pre>{diff.after}</pre>
                </section>
            </div>
        </Dialog>
    )
}
