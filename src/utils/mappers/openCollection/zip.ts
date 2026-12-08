import type { ImportedFile } from '@/utils/mappers/environmentFormat'
import { parseYaml, readDocument } from '@/utils/mappers/openCollection/read'
import { MB } from '#shared/units.ts'

/** A zipped collection folder: `opencollection.yml`, a `.yml` per request and folder.yml files. */

type Json = Record<string, any>

const ROOT_FILE = 'opencollection.yml'
const FOLDER_FILE = 'folder.yml'
const ENVIRONMENTS_DIRECTORY = 'environments'
const MAX_UNPACKED_BYTES = 50 * MB

const END_SIGNATURE = 0x06054b50
const END_SIZE = 22
const ENTRY_SIGNATURE = 0x02014b50
const ENTRY_SIZE = 46
const LOCAL_SIZE = 30
const STORED = 0
const DEFLATED = 8

const damaged = () => new Error('This ZIP file is damaged or uses a method that cannot be read.')

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))

    return new Response(stream).text()
}

/** The `.yml` files of an archive, by path. */
async function unzip(buffer: ArrayBuffer): Promise<Map<string, string>> {
    const view = new DataView(buffer)
    const decoder = new TextDecoder()
    let end = buffer.byteLength - END_SIZE

    while (end >= 0 && view.getUint32(end, true) !== END_SIGNATURE) {
        end -= 1
    }

    if (end < 0) {
        throw damaged()
    }

    const files = new Map<string, string>()
    let offset = view.getUint32(end + 16, true)
    let unpacked = 0

    for (let index = 0; index < view.getUint16(end + 10, true); index += 1) {
        if (view.getUint32(offset, true) !== ENTRY_SIGNATURE) {
            throw damaged()
        }

        const method = view.getUint16(offset + 10, true)
        const size = view.getUint32(offset + 20, true)
        const nameLength = view.getUint16(offset + 28, true)
        const skipped = view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
        const local = view.getUint32(offset + 42, true)
        const path = decoder
            .decode(new Uint8Array(buffer, offset + ENTRY_SIZE, nameLength))
            .replaceAll('\\', '/')

        unpacked += view.getUint32(offset + 24, true)
        offset += ENTRY_SIZE + nameLength + skipped

        if (!path.endsWith('.yml') || path.startsWith('__MACOSX/')) {
            continue
        }

        if (unpacked > MAX_UNPACKED_BYTES) {
            throw new Error('This ZIP file is too large to import.')
        }

        const start =
            local + LOCAL_SIZE + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
        const bytes = new Uint8Array(buffer, start, size)

        if (method === STORED) {
            files.set(path, decoder.decode(bytes))
        } else if (method === DEFLATED) {
            files.set(path, await inflate(bytes))
        } else {
            throw damaged()
        }
    }

    return files
}

/** The items of one directory, folders nested. */
function readDirectory(files: Map<string, string>, directory: string): Json[] {
    const nodes: Json[] = []
    const folders = new Set<string>()

    for (const [path, text] of files) {
        if (!path.startsWith(directory)) {
            continue
        }

        const [name, ...rest] = path.slice(directory.length).split('/')

        if (rest.length > 0) {
            folders.add(name)
        } else if (name !== ROOT_FILE && name !== FOLDER_FILE) {
            nodes.push(parseYaml(text))
        }
    }

    for (const name of [...folders].sort()) {
        if (name === ENVIRONMENTS_DIRECTORY) {
            continue
        }

        const inside = `${directory}${name}/`
        const own = files.get(`${inside}${FOLDER_FILE}`)
        const folder = own ? parseYaml(own) : {}

        nodes.push({
            ...folder,
            info: {
                name,
                ...folder.info,
                type: 'folder',
            },
            items: readDirectory(files, inside),
        })
    }

    return nodes
}

export async function readZip(buffer: ArrayBuffer, order: number): Promise<ImportedFile[]> {
    const files = await unzip(buffer)
    const rootPath = [...files.keys()]
        .filter((path) => path === ROOT_FILE || path.endsWith(`/${ROOT_FILE}`))
        .sort((a, b) => a.length - b.length)[0]

    if (rootPath === undefined) {
        throw new Error(
            `This ZIP file has no ${ROOT_FILE}. Collections of .bru files are not read.`,
        )
    }

    const directory = rootPath.slice(0, -ROOT_FILE.length)
    const root = parseYaml(files.get(rootPath)!)
    const environmentDirectory = `${directory}${ENVIRONMENTS_DIRECTORY}/`
    const environments = [...files]
        .filter(([path]) => path.startsWith(environmentDirectory))
        .map(([, text]) => parseYaml(text))

    return readDocument(
        {
            ...root,
            items: readDirectory(files, directory),
            config: {
                ...root.config,
                environments,
            },
        },
        order,
    )
}
