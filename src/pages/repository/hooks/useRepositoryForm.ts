import { type FormEvent, useState } from 'react'

import { confirm } from '@/components'
import { DEFAULT_BRANCH } from '@/pages/repository/logic/config'
import {
    connectRepository,
    disconnectRepository,
    saveRepositoryLogin,
    useRepository,
    useWorkspace,
} from '@/stores'

export function useRepositoryForm(onDone: () => void) {
    const link = useRepository((state) => state.state?.link)
    const busy = useRepository((state) => state.busy)
    const error = useRepository((state) => state.error)
    const role = useWorkspace((state) => state.role)
    const login = useRepository((state) => state.login)
    const [url, setUrl] = useState(link?.url ?? login?.url ?? '')
    const [branch, setBranch] = useState(link?.branch ?? DEFAULT_BRANCH)
    const [folder, setFolder] = useState(link?.folder ?? '')
    const [username, setUsername] = useState(login?.username ?? '')
    const [token, setToken] = useState('')
    const isOwner = role === 'owner'
    const hasSavedToken = Boolean(login && login.url === (isOwner ? url.trim() : link?.url))
    const [wantsOn, setWantsOn] = useState(false)
    const isOn = Boolean(link) || wantsOn
    const auth = {
        username: username.trim(),
        token: token.trim(),
    }

    async function submit(event: FormEvent) {
        event.preventDefault()

        // Members other than the owner only keep their own token.
        if (!isOwner && link) {
            if (await saveRepositoryLogin(auth)) {
                onDone()
            }

            return
        }

        const connected = await connectRepository({
            url: url.trim(),
            branch: branch.trim(),
            folder: folder.trim(),
            auth,
        })

        if (connected) {
            onDone()
        }
    }

    async function disconnect() {
        const sure = await confirm({
            title: 'Disconnect repository',
            message:
                'Collections and environments stay in the workspace. Commits that are not pushed are lost.',
            action: 'Disconnect',
        })

        if (sure && (await disconnectRepository())) {
            setWantsOn(false)
        }
    }

    // Switching off a connected repository disconnects it, after a question.
    function toggle(on: boolean) {
        if (!on && link) {
            void disconnect()
        } else {
            setWantsOn(on)
        }
    }

    return {
        url,
        setUrl,
        branch,
        setBranch,
        folder,
        setFolder,
        username,
        setUsername,
        token,
        setToken,
        hasSavedToken,
        tokenPlaceholder: hasSavedToken ? 'Saved. Type a new one to replace it.' : '',
        error,
        submit,
        toggle,
        isOn,
        showsFields: isOwner ? isOn : Boolean(link),
        isOwner,
        isBusy: Boolean(busy),
        isUnavailable: !isOwner && !link,
        submitLabel: isOwner ? 'Connect' : 'Save token',
        intro: link
            ? `Connected to ${link.url}.`
            : 'Share this workspace’s collections and environments through a git repository (Gitea, GitHub, GitLab or any other over HTTPS).',
    }
}
