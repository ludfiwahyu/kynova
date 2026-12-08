import { downloadText } from '@/utils/browser/download'
import type { ItemsById } from '@/utils/collections/tree'
import { exportEnvironment, exportPostmanEnvironment } from '@/utils/mappers/environmentFormat'
import { exportCollection, exportPostmanCollection } from '@/utils/mappers/exportFormat'
import { MIME } from '#shared/http.ts'
import type { Environment } from '#shared/types.ts'

export type ExportTarget = 'kynova' | 'postman' | 'bruno'

// The YAML library is loaded only when a file of that format is written or read.
const loadWriter = () => import('@/utils/mappers/openCollection/write')

export async function downloadCollection(
    items: ItemsById,
    collectionId: string,
    target: ExportTarget,
): Promise<void> {
    const { name } = items[collectionId]

    if (target === 'kynova') {
        downloadText(`${name}.collection.json`, exportCollection(items, collectionId))

        return
    }

    if (target === 'postman') {
        downloadText(
            `${name}.postman_collection.json`,
            exportPostmanCollection(items, collectionId),
        )

        return
    }

    const { writeOpenCollection } = await loadWriter()

    downloadText(`${name}.yml`, writeOpenCollection(items, collectionId), MIME.yaml)
}

export async function downloadEnvironmentFile(
    environment: Environment,
    target: ExportTarget,
): Promise<void> {
    if (target === 'kynova') {
        downloadText(`${environment.name}.environment.json`, exportEnvironment(environment))

        return
    }

    if (target === 'postman') {
        downloadText(
            `${environment.name}.postman_environment.json`,
            exportPostmanEnvironment(environment),
        )

        return
    }

    const { writeBrunoEnvironment } = await loadWriter()

    downloadText(`${environment.name}.json`, writeBrunoEnvironment(environment))
}
