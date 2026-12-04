import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

import { secret } from '#server/database/targets.ts'
import { loadRepositoryAuth, saveRepositoryAuthDoc } from '#server/services/docs.ts'
import type { RepositoryAuth } from '#shared/repository.ts'

const CIPHER = 'aes-256-gcm'
const IV_BYTES = 12

export interface SavedAuth extends RepositoryAuth {
    url: string
}

function key(): Buffer {
    return createHash('sha256').update(`repository-auth:${secret()}`).digest()
}

/** Ties the sealed text to one person, workspace and address, so it is no use copied elsewhere. */
function context(workspaceId: string, userId: string, url: string): Buffer {
    return Buffer.from(JSON.stringify([workspaceId, userId, url]))
}

export async function saveAuth(
    workspaceId: string,
    userId: string,
    { url, username, token }: SavedAuth,
): Promise<void> {
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv(CIPHER, key(), iv).setAAD(context(workspaceId, userId, url))
    const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])

    await saveRepositoryAuthDoc(workspaceId, {
        id: userId,
        url,
        username,
        token: [iv, cipher.getAuthTag(), sealed].map((part) => part.toString('hex')).join(':'),
    })
}

/** `null` when nothing is saved, or it was sealed with another server's secret. */
export async function savedAuth(workspaceId: string, userId: string): Promise<SavedAuth | null> {
    const stored = await loadRepositoryAuth(workspaceId, userId)

    if (!stored) {
        return null
    }

    const [iv, tag, sealed] = stored.token.split(':').map((part) => Buffer.from(part, 'hex'))

    try {
        const decipher = createDecipheriv(CIPHER, key(), iv)
            .setAAD(context(workspaceId, userId, stored.url))
            .setAuthTag(tag)
        const token = Buffer.concat([decipher.update(sealed), decipher.final()]).toString('utf8')

        return {
            url: stored.url,
            username: stored.username,
            token,
        }
    } catch {
        return null
    }
}
