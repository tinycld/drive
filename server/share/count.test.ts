// A link that is removed between its check and the count. No request can be made to meet that moment
import { describe, expect, test } from 'vitest'
import { countLinkDownload } from './count'

function linkOf(row: { downloads: number; day_downloads: number; download_day: null } | null) {
    const writes: unknown[] = []
    const tx = {
        get: async () => row,
        update: async (_collection: string, _id: string, values: unknown) => {
            writes.push(values)
        },
    }
    const db = { transaction: <T>(run: (own: typeof tx) => Promise<T>) => run(tx) }
    return { db: db as unknown as Parameters<typeof countLinkDownload>[0], writes }
}

describe('countLinkDownload', () => {
    test('counts one download', async () => {
        const { db, writes } = linkOf({ downloads: 2, day_downloads: 2, download_day: null })
        expect(await countLinkDownload(db, 'link')).toBe('counted')
        const day = new Date().toISOString().slice(0, 10)
        expect(writes).toEqual([{ downloads: 3, day_downloads: 1, download_day: day }])
    })

    test('says that a link went away, and not that it has no download left', async () => {
        const { db, writes } = linkOf(null)
        expect(await countLinkDownload(db, 'link')).toBe('gone')
        expect(writes).toEqual([])
    })
})
