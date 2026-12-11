import { FolderSync, RefreshCw, Unlink } from 'lucide-react'

import { Button, EmptyState, FetchingProgress, FormError, Input } from '@/components'
import { FetchDialog } from '@/pages/project/components/FetchDialog'
import { SyncDialog } from '@/pages/project/components/SyncDialog'
import { useProjectView } from '@/pages/project/hooks/useProjectView'
import { PROJECT_ICON_SIZE } from '@/pages/project/logic/config'

export function ProjectView() {
    const view = useProjectView()

    return (
        <div className="git-body">
            {view.cards.length === 0 && (
                <EmptyState title="No linked project">
                    Link a backend project from the Collections view (Scan a project). Its routes
                    become requests, and Kynova keeps them in docs/api in the project.
                </EmptyState>
            )}

            {view.cards.map((card) => (
                <section
                    key={card.link.id}
                    className="project-card"
                    aria-label={card.name}
                >
                    <h3 className="project-name">{card.name}</h3>

                    <span
                        className="project-folder"
                        title={card.link.folder}
                    >
                        {card.link.folder}
                    </span>

                    <span className="git-note">{card.link.ignore}</span>
                    <span className="git-note">{card.fetched}</span>
                    <span className="git-note">{card.synced}</span>

                    <div className="project-actions">
                        <Button
                            icon={<RefreshCw size={PROJECT_ICON_SIZE} />}
                            title="Read the code again and bring new or changed routes into the collection"
                            disabled={view.isBusy || card.isMissing}
                            onClick={() => view.fetch(card.link)}
                        >
                            Fetch from code
                        </Button>

                        <Button
                            icon={<FolderSync size={PROJECT_ICON_SIZE} />}
                            title="Bring docs/api changes into the database and write the database's changes to docs/api"
                            disabled={view.isBusy || card.isMissing}
                            onClick={() => view.sync(card.link)}
                        >
                            Sync docs/api
                        </Button>

                        <Button
                            variant="icon"
                            icon={<Unlink size={PROJECT_ICON_SIZE} />}
                            aria-label="Unlink project"
                            title="Unlink project"
                            disabled={view.isBusy}
                            onClick={() => view.unlink(card.link)}
                        />
                    </div>

                    <label className="scan-option">
                        <Input
                            variant="plain"
                            type="checkbox"
                            checked={card.link.options.groupByResource}
                            disabled={view.isBusy}
                            onChange={() => view.toggleOption(card.link, 'groupByResource')}
                        />
                        New routes go in a folder per resource
                    </label>

                    <label className="scan-option">
                        <Input
                            variant="plain"
                            type="checkbox"
                            checked={card.link.options.ruleComments}
                            disabled={view.isBusy}
                            onChange={() => view.toggleOption(card.link, 'ruleComments')}
                        />
                        Field rules as comments in bodies
                    </label>
                </section>
            ))}

            {view.isFetching && <FetchingProgress label="Reading the code" />}

            {view.message && <p className="git-note">{view.message}</p>}

            {view.error && <FormError>{view.error}</FormError>}

            {view.hasFetchPreview && <FetchDialog />}

            {view.hasSyncPreview && <SyncDialog />}
        </div>
    )
}
