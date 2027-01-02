// A link that is removed between its check and the count. No request can be made to meet that moment
import { describe, expect, test } from 'vitest'
import { countLinkDownload } from './count'

// Core asks for the limits of the operator with a create that its hook refuses with them
const noLimits = () =>
    Object.assign(new Error('{"lifetime":0,"perDay":0}'), { reason: 'share_download_limits' })

describe('countLinkDownload', () => {
    test('says that a link went away, and not that it has no download left', async () => {
        const writes: unknown[] = []
        const tx = {
            create: async () => {
                throw noLimits()
            },
            get: async () => null,
            update: async (_collection: string, _id: string, values: unknown) => {
                writes.push(values)
            },
        }
        const db = { transaction: <T>(run: (own: typeof tx) => Promise<T>) => run(tx) }
        const counted = await countLinkDownload(
            db as unknown as Parameters<typeof countLinkDownload>[0],
            'link'
        )
        expect(counted).toBe('gone')
        expect(writes).toEqual([])
    })
})
