import { ArrowDownToLine, ArrowUpFromLine, GitPullRequest, Plus, RefreshCw } from 'lucide-react'

import {
    Button,
    EmptyState,
    FetchingProgress,
    FormError,
    Input,
    NameDialog,
    Select,
    SidebarToolbar,
} from '@/components'
import { ChangeRows } from '@/pages/repository/components/ChangeRows'
import { DiffDialog } from '@/pages/repository/components/DiffDialog'
import { PullDialog } from '@/pages/repository/components/PullDialog'
import { useSourceControl } from '@/pages/repository/hooks/useSourceControl'
import { ICON_SIZE, NO_MERGE } from '@/pages/repository/logic/config'

export function SourceControlView() {
    const git = useSourceControl()

    return (
        <div className="sidebar-body">
            <SidebarToolbar title="Source Control">
                <Button
                    variant="icon"
                    title="New branch"
                    aria-label="New branch"
                    disabled={!git.canWrite}
                    icon={<Plus size={ICON_SIZE} />}
                    onClick={git.askBranchName}
                />
            </SidebarToolbar>

            {!git.link ? (
                <EmptyState title="No repository">
                    Add one under Connection, in the top bar.
                </EmptyState>
            ) : (
                <div className="sidebar-scroll git-body">
                    <p
                        className="git-note truncate"
                        title={git.location}
                    >
                        {git.location}
                    </p>

                    <Select
                        label="Branch"
                        value={git.link.branch}
                        options={git.branchOptions}
                        disabled={!git.canWrite}
                        onChange={git.chooseBranch}
                    />

                    <p className="git-note">{git.counts}</p>

                    <div className="git-line">
                        <Button
                            icon={<RefreshCw size={ICON_SIZE} />}
                            disabled={!git.canWrite}
                            onClick={git.fetch}
                        >
                            Fetch
                        </Button>

                        <Button
                            icon={<ArrowDownToLine size={ICON_SIZE} />}
                            disabled={!git.canWrite}
                            onClick={git.pull}
                        >
                            Pull
                        </Button>

                        <Button
                            icon={<ArrowUpFromLine size={ICON_SIZE} />}
                            disabled={!git.canPush}
                            onClick={git.push}
                        >
                            Push
                        </Button>
                    </div>

                    {git.isFetching && <FetchingProgress label="Fetching from the server" />}

                    {git.error && <FormError alert>{git.error}</FormError>}
                    {git.message && (
                        <p
                            className="git-note"
                            role="status"
                        >
                            {git.message}
                        </p>
                    )}

                    <h3 className="git-heading">{git.changesTitle}</h3>

                    {git.isEmpty ? (
                        <p className="git-note">
                            Nothing to commit. Unsaved request edits show here after Save.
                        </p>
                    ) : (
                        <ChangeRows
                            rows={git.rows}
                            disabled={!git.canWrite}
                            onToggle={git.toggle}
                            onOpen={git.openDiff}
                            onDiscard={git.discard}
                        />
                    )}

                    {git.mustPull && <p className="git-note">Pull before you commit.</p>}

                    <form
                        className="git-line"
                        onSubmit={git.commit}
                    >
                        <Input
                            className="grow"
                            aria-label="Commit message"
                            placeholder="Commit message"
                            value={git.text}
                            onValueChange={git.setText}
                        />

                        <Button
                            submit
                            variant="primary"
                            disabled={!git.canCommit}
                        >
                            Commit
                        </Button>
                    </form>

                    <Select
                        label="Merge a branch into this one"
                        value={NO_MERGE}
                        options={git.mergeOptions}
                        disabled={!git.canMerge}
                        onChange={git.merge}
                    />

                    {git.pullRequest && (
                        <a
                            className="git-line"
                            href={git.pullRequest}
                            target="_blank"
                            rel="noreferrer"
                        >
                            <GitPullRequest size={ICON_SIZE} />
                            {git.pullRequestLabel}
                        </a>
                    )}

                    <h3 className="git-heading">History</h3>

                    <ul className="git-list">
                        {git.commits.map((commit) => (
                            <li key={commit.id}>
                                <p
                                    className="truncate"
                                    title={commit.message}
                                >
                                    {commit.message}
                                </p>
                                <p className="git-note">{commit.detail}</p>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {git.preview && <PullDialog />}

            {git.diff && (
                <DiffDialog
                    diff={git.diff}
                    onClose={git.closeDiff}
                />
            )}

            {git.isNaming && (
                <NameDialog
                    title="New branch"
                    label="Branch name"
                    action="Create branch"
                    onClose={git.cancelBranchName}
                    onSubmit={git.createBranch}
                />
            )}
        </div>
    )
}
