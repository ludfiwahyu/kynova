import { confirm } from '@/components'
import { createEnvironment, deleteEnvironment, editNameSoon, openTab } from '@/stores'
import type { Environment } from '#shared/types.ts'

export function newEnvironment(): void {
    const environment = createEnvironment()

    editNameSoon(environment.id)
    openTab({
        kind: 'environment',
        id: environment.id,
    })
}

export async function confirmDelete(environment: Environment) {
    const confirmed = await confirm({
        title: `Delete ${environment.name}?`,
        message:
            'Its variables are deleted for every member of the workspace. This cannot be undone.',
        action: 'Delete environment',
    })

    if (confirmed) {
        deleteEnvironment(environment.id)
    }
}

export function sortedByName(environments: Record<string, Environment>): Environment[] {
    return Object.values(environments).sort((a, b) => a.name.localeCompare(b.name))
}
