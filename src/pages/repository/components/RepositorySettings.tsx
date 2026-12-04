import { Button, Field, FormError, Input, Switch } from '@/components'
import { useRepositoryForm } from '@/pages/repository/hooks/useRepositoryForm'
import type { RepositorySettingsProps } from '@/pages/repository/types'

export function RepositorySettings({ onDone }: RepositorySettingsProps) {
    const form = useRepositoryForm(onDone)

    return (
        <div className="contents">
            <p className="db-intro">{form.intro}</p>

            {form.isOwner && (
                <div className="git-line">
                    <span className="grow">Share through git</span>

                    <Switch
                        label="Share through git"
                        checked={form.isOn}
                        disabled={form.isBusy}
                        onChange={form.toggle}
                    />
                </div>
            )}

            {form.isUnavailable && (
                <p className="muted">Only the workspace owner can connect a repository.</p>
            )}

            {form.showsFields && (
                <form
                    className="dialog-body"
                    onSubmit={form.submit}
                >
                    {form.isOwner && (
                        <div className="contents">
                            <Field label="Repository address">
                                <Input
                                    required
                                    type="url"
                                    placeholder="https://git.example.com/team/api.git"
                                    value={form.url}
                                    onValueChange={form.setUrl}
                                />
                            </Field>

                            <Field label="Branch">
                                <Input
                                    required
                                    value={form.branch}
                                    onValueChange={form.setBranch}
                                />
                            </Field>

                            <Field label="Folder in the repository (empty for its root)">
                                <Input
                                    placeholder="api"
                                    value={form.folder}
                                    onValueChange={form.setFolder}
                                />
                            </Field>
                        </div>
                    )}

                    <Field label="Username">
                        <Input
                            autoComplete="off"
                            value={form.username}
                            onValueChange={form.setUsername}
                        />
                    </Field>

                    <Field label="Access token">
                        <Input
                            required={!form.hasSavedToken}
                            placeholder={form.tokenPlaceholder}
                            type="password"
                            autoComplete="off"
                            value={form.token}
                            onValueChange={form.setToken}
                        />
                    </Field>

                    <p className="git-note">
                        The token is saved encrypted for your account only and is not shown again.
                        Give it access to this repository only.
                    </p>

                    {form.error && <FormError alert>{form.error}</FormError>}

                    <div className="git-line">
                        <span className="grow" />

                        <Button
                            submit
                            variant="primary"
                            disabled={form.isBusy}
                        >
                            {form.submitLabel}
                        </Button>
                    </div>
                </form>
            )}
        </div>
    )
}
