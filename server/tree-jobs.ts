// The work on a tree that goes in parts: the marks of the trash, the rows of `drive/access` that a restore shows again,
// and those that a new share or a move gives to the items below. Each run reads the tree as it is then, does one part in one transaction, and enqueues
// the next part in it. So a job can run again, and it goes on after a stop of the server
import { jobs, type Tx } from 'ferrobase:server'
import { z } from 'zod'
import { updateGuests } from './guest-rows'
import { type Cursor, type Grant, giveRights, grantsOf, PAGE, pageBelow, placeOf } from './tree'

const MARK = 'drive.mark-tree'
const SPREAD = 'drive.spread-tree'

const id = z.string().min(1)
const cursor = z.object({ depth: z.number().int().min(0), id: z.string() })
const markArgs = z.object({ root: id, after: cursor.optional() })
const spreadArgs = z.object({ root: id, share: id.optional(), after: cursor.optional() })

const START: Cursor = { depth: 0, id: '' }

export const enqueueMarks = (root: string) => jobs.enqueue(MARK, { root })
export const enqueueSpread = (root: string, share?: string) =>
    jobs.enqueue(SPREAD, share ? { root, share } : { root })

const cursorOf = ({ depth, id }: Cursor) => ({ depth, id })

jobs.define<z.infer<typeof markArgs>>(MARK, async ({ payload, db }) => {
    const { root, after = START } = markArgs.parse(payload)
    await db.transaction(async tx => {
        const { trashRoot } = await placeOf(tx, root, { viaDocument: true })
        const page = await pageBelow(tx, root, trashRoot ?? '', after)
        const marks = new Map<string, { at: number | null; ids: string[] }>()
        const cleared: string[] = []
        for (const item of page) {
            // An item that a person put in the trash by itself keeps its marks
            if (item.mark === item.id) continue
            if (!item.mark) {
                if (item.trashed_root) cleared.push(item.id)
            } else if (item.trashed_root !== item.mark || item.trashed_at !== item.mark_at) {
                const found = marks.get(item.mark) ?? { at: item.mark_at, ids: [] }
                found.ids.push(item.id)
                marks.set(item.mark, found)
            }
        }
        let written = cleared.length
        // Raw SQL: a write for each item of a large tree. It skips the validation, the hooks and the audit log. This is
        // safe: the two values are a copy of those of one validated, audited write of the item above
        for (const [mark, { at, ids }] of marks) {
            written += ids.length
            await tx.sql`UPDATE drive_items SET trashed_at = ${at}, trashed_root = ${mark}
                WHERE id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
        }
        if (cleared.length > 0) {
            // Raw SQL: as above, for the items that left the trash
            await tx.sql`UPDATE drive_items SET trashed_at = NULL, trashed_root = NULL
                WHERE trashed_root IS NOT NULL AND id IN (SELECT value FROM json_each(${JSON.stringify(cleared)}))`
        }
        // A restore shows the rows of the items below here, in parts. The state of now decides: an item that is in the
        // trash again, or by itself, has a mark. Raw SQL: it skips the validation and the hooks of `drive/access`,
        // which has no hook, and copies the restore of one validated write
        const live = JSON.stringify(page.filter(item => !item.mark).map(item => item.id))
        const most = Math.max(PAGE - written, 0)
        const shown = await tx.sql<{
            user: string | null
        }>`UPDATE drive_access SET hidden = 0 WHERE id IN (
                SELECT id FROM drive_access WHERE hidden = 1 AND item IN (SELECT value FROM json_each(${live}))
                LIMIT ${most}
            ) RETURNING user`
        await updateGuests(
            tx,
            shown.map(row => row.user)
        )
        const last = page.at(-1)
        // A page with more rows than one transaction writes runs again
        const isLeft =
            shown.length === most &&
            (
                await tx.sql`SELECT 1 AS found FROM drive_access
                    WHERE hidden = 1 AND item IN (SELECT value FROM json_each(${live})) LIMIT 1`
            ).length > 0
        if (isLeft) await jobs.enqueue(MARK, payload)
        else if (last && page.length === PAGE) {
            await jobs.enqueue(MARK, { root, after: cursorOf(last) })
        }
        return null
    })
})

/** Gives the items of one page their rows, and the place where the next run starts, or null at the end. */
async function spreadPage(tx: Tx, root: string, after: Cursor): Promise<Cursor | null> {
    const { owner, trashRoot } = await placeOf(tx, root, { viaDocument: true })
    const page = await pageBelow(tx, root, trashRoot ?? '', after)
    const rows = new Map<string, Grant[]>()
    let written = 0
    for (const item of page) {
        // The root has its rows from the write that started the job
        if (item.depth === 0) continue
        const source = item.attached_to || item.parent
        if (!source) continue
        // The source is above the item, so this run or an earlier one gave it its rows already
        const above = rows.get(source) ?? (await grantsOf(tx, source))
        rows.set(source, above)
        const place = { owner, trashRoot: item.mark || null }
        written += await giveRights(tx, item, place, above)
        if (written >= PAGE) return cursorOf(item)
    }
    const last = page.at(-1)
    return last && page.length === PAGE ? cursorOf(last) : null
}

jobs.define<z.infer<typeof spreadArgs>>(SPREAD, async ({ payload, db }) => {
    const { root, share, after = START } = spreadArgs.parse(payload)
    await db.transaction(async tx => {
        // With the share gone, its rows are gone too
        if (share && (await tx.get('drive/shares', share, { fields: [] })) === null) return null
        const next = await spreadPage(tx, root, after)
        if (next) await jobs.enqueue(SPREAD, { root, ...(share && { share }), after: next })
        // Only the last part says that the share reaches all items, so a job that failed for good never does
        else if (share) await tx.update('drive/shares', share, { spread_at: Date.now() })
        return null
    })
})
