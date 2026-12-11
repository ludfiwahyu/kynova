import { confirm } from '@/components'
import { toProjectCards } from '@/pages/project/logic/mappers'
import {
    fetchProject,
    setProjectOptions,
    syncProject,
    unlinkProject,
    useProjects,
    useWorkspace,
} from '@/stores'
import type { ProjectLink, ProjectOptions } from '#shared/project.ts'

export function useProjectView() {
    const { links, busy, error, message, fetchPreview, syncPreview } = useProjects()
    const items = useWorkspace((state) => state.items)

    function toggleOption(link: ProjectLink, option: keyof ProjectOptions) {
        void setProjectOptions(link.id, {
            ...link.options,
            [option]: !link.options[option],
        })
    }

    async function unlink(link: ProjectLink) {
        const isSure = await confirm({
            title: 'Unlink project',
            message: `Kynova stops reading ${link.folder}. The collection, docs/api and the project's files stay as they are.`,
            action: 'Unlink',
        })

        if (isSure) {
            void unlinkProject(link.id)
        }
    }

    return {
        cards: toProjectCards(links, items),
        isBusy: Boolean(busy),
        isFetching: busy === 'fetch',
        error,
        message,
        hasFetchPreview: Boolean(fetchPreview),
        hasSyncPreview: Boolean(syncPreview),
        fetch: (link: ProjectLink) => void fetchProject(link.id),
        sync: (link: ProjectLink) => void syncProject(link.id),
        toggleOption,
        unlink: (link: ProjectLink) => void unlink(link),
    }
}
