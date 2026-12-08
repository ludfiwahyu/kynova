import { type ImportedFile, importFile } from '@/utils/mappers/environmentFormat'

/**
 * Reads a file chosen or dropped for import: a v2.1 collection or environment, or an
 * OpenCollection `.yml`, a zipped collection folder, or a Bruno JSON export.
 * One file can hold a collection and its environments. Throws when it is none of these.
 */
export async function readImport(file: File, order: number): Promise<ImportedFile[]> {
    if (/\.zip$/i.test(file.name)) {
        const { readZip } = await import('@/utils/mappers/openCollection/zip')

        return readZip(await file.arrayBuffer(), order)
    }

    const text = await file.text()

    if (/\.ya?ml$/i.test(file.name)) {
        const { readYaml } = await import('@/utils/mappers/openCollection/read')

        return readYaml(text, order)
    }

    let data

    try {
        data = JSON.parse(text)
    } catch (error) {
        throw new Error('This file is not valid JSON.', { cause: error })
    }

    // `items` and `variables` with `name` keys mark the other app's JSON, not a v2.1 file.
    if (data?.items || data?.variables || data?.environments) {
        const { readBrunoJson } = await import('@/utils/mappers/openCollection/json')
        const read = readBrunoJson(data, order)

        if (read) {
            return read
        }
    }

    return [importFile(text, order)]
}
