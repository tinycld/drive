// What follows the content and the owner of an item, in one job for the write: the real size of a new file, and the
// owner of the versions. A client gives `size` with a new item, and a hook cannot read a file (G60)
import { type Db, files, hooks, jobs, log } from 'ferrobase:server'
import { z } from 'zod'

const CHECK = 'drive.check-items'
// The items of one run, and the versions of one transaction
const ITEMS_AT_ONCE = 50
const VERSIONS_AT_ONCE = 200
// A payload has at most 256 KiB, and an id takes 29 bytes of it
const IDS_AT_MOST = 5_000

const checkArgs = z.object({ ids: z.array(z.string().min(1)).min(1) })

hooks.beforeCommit('drive/items', async ({ changes }) => {
    const ids: string[] = []
    for (const { record, old } of changes) {
        if (record === null) continue
        const isNewContent = old === null ? record.file : record.file !== old.file
        if (isNewContent || (old !== null && record.owner !== old.owner)) ids.push(record.id)
    }
    for (let at = 0; at < ids.length; at += IDS_AT_MOST) {
        await jobs.enqueue(CHECK, { ids: ids.slice(at, at + IDS_AT_MOST) })
    }
})

/** The size of the stored file, or null when it is gone. */
async function storedSize(id: string) {
    try {
        const { file, body } = await files.get(id)
        await body.cancel()
        return file.size
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'not_found') return null
        throw error
    }
}

const isStorageFull = (error: unknown) =>
    error instanceof Error && 'reason' in error && error.reason === 'storage_full'

/** The counters of the storage do not see raw SQL. The recount of `server/storage.ts` corrects them. */
const recount = () => jobs.enqueue('storage-recount', {}, { key: 'storage-recount' })

async function correctSize(db: Db, id: string) {
    const item = await db.get('drive/items', id, { fields: ['file', 'size'] as const })
    if (!item?.file) return
    const size = await storedSize(item.file)
    if (size === null || size === item.size) return
    // With a file that came after the read, the job of that write reads it
    const isSame = async (read: Pick<Db, 'get'>) =>
        (await read.get('drive/items', id, { fields: ['file'] as const }))?.file === item.file
    try {
        await db.transaction(async tx => {
            if (await isSame(tx)) await tx.update('drive/items', id, { size })
            return null
        })
    } catch (error) {
        if (!isStorageFull(error)) throw error
        // The file is there, so its bytes count, also above the limit: the next upload is then refused. Raw SQL: it
        // skips the validation and the hooks, and writes the size that the server itself read
        await db.transaction(async tx => {
            if (await isSame(tx))
                await tx.sql`UPDATE drive_items SET size = ${size} WHERE id = ${id}`
            return null
        })
        log.warn('drive.storage', 'a file passed the storage limit with a wrong size', { item: id })
        await recount()
    }
}

/** The versions of these items whose owner is not the owner of the item. True when some are left. */
async function giveVersions(db: Db, ids: readonly string[]) {
    const changed = await db.transaction(async tx => {
        // Raw SQL: one item can have many versions. It skips the validation and the storage counters. This is safe: the
        // value is the owner of the item of the version, which was validated
        const rows = await tx.sql`UPDATE drive_versions SET owner =
                (SELECT owner FROM drive_items WHERE drive_items.id = drive_versions.item)
            WHERE id IN (
                SELECT v.id FROM json_each(${JSON.stringify(ids)}) AS wanted
                    CROSS JOIN drive_versions AS v ON v.item = wanted.value
                    CROSS JOIN drive_items AS i ON i.id = v.item
                WHERE v.owner != i.owner LIMIT ${VERSIONS_AT_ONCE}
            ) RETURNING id`
        return rows.length
    })
    if (changed > 0) await recount()
    return changed === VERSIONS_AT_ONCE
}

jobs.define<z.infer<typeof checkArgs>>(CHECK, async ({ payload, db }) => {
    const { ids } = checkArgs.parse(payload)
    const part = ids.slice(0, ITEMS_AT_ONCE)
    for (const id of part) await correctSize(db, id)
    const isLeft = await giveVersions(db, part)
    const rest = isLeft ? ids : ids.slice(part.length)
    if (rest.length > 0) await jobs.enqueue(CHECK, { ids: rest })
})
