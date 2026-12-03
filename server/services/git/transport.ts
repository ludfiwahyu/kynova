import type { HttpClient } from 'isomorphic-git'
import { fetch } from 'undici'

import { config } from '#server/config.ts'
import { HttpError } from '#server/http/router.ts'
import { assertPublicAddress, parseTarget, publicOnlyAgent } from '#server/services/proxy/proxy.ts'
import { STATUS } from '#shared/http.ts'

const TIMEOUT_MS = 60_000

/** The address of a repository, refused when it is not plain HTTP(S) or carries a password. */
export function repositoryUrl(value: string): URL {
    const url = parseTarget(value)

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new HttpError(STATUS.badRequest, 'Use the HTTPS address of the repository.')
    }

    if (url.username || url.password) {
        throw new HttpError(
            STATUS.badRequest,
            'Leave the username and password out of the address; enter them below it.',
        )
    }

    if (!config.allowPrivateTargets) {
        assertPublicAddress(url)
    }

    return url
}

async function collect(chunks: AsyncIterable<Uint8Array> | Uint8Array[]): Promise<Buffer> {
    const parts: Uint8Array[] = []

    for await (const chunk of chunks) {
        parts.push(chunk)
    }

    return Buffer.concat(parts)
}

/**
 * The HTTP client git talks through. Redirects are refused, so an address that passed the
 * private-network check cannot send the server (and the token) somewhere else.
 */
export const transport: HttpClient = {
    async request({ url, method = 'GET', headers = {}, body }) {
        const response = await fetch(url, {
            method,
            headers,
            body: body ? await collect(body as unknown as Uint8Array[]) : undefined,
            redirect: 'manual',
            signal: AbortSignal.timeout(TIMEOUT_MS),
            dispatcher: config.allowPrivateTargets ? undefined : publicOnlyAgent,
        })

        if (response.status >= 300 && response.status < 400) {
            throw new HttpError(
                STATUS.badRequest,
                'The git server redirected. Use the final repository address (often ending in .git).',
            )
        }

        const data = new Uint8Array(await response.arrayBuffer())

        return {
            url: response.url,
            method,
            statusCode: response.status,
            statusMessage: response.statusText,
            headers: Object.fromEntries(response.headers),
            body: [data] as unknown as AsyncIterableIterator<Uint8Array>,
        }
    },
}
