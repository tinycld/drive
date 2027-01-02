// The files of a person who leaves. With a new owner, core gives that person each item, version and link of the leaver
// (`offboard: 'reassign'`). The items of the root of the leaver first go into one folder of the new owner.
//
// Each step is one statement of raw SQL, not a read and a write for each row: a person can have more rows than one read
// gives, and all hooks of a delete have 5 s together. The delete runs no `beforeCommit` hook, so no rows of
// `drive/access` follow a write here, and this file writes them itself
import { hooks, jobs, newId, type Tx } from 'ferrobase:server'
import { safeName } from '@tinycld/drive/shared/name'
import { updateGuests } from './guest-rows'
import { freeNameOf } from './names'

/** Moves the items of the root into a new folder of the new owner, and gives their number. */
async function gather(db: Tx, leaver: { id: string; name: string }, heir: string) {
    // A count, and no `RETURNING` below: an answer has at most 10,000 rows
    const [count] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM drive_items
        WHERE owner = ${leaver.id} AND parent IS NULL AND COALESCE(attached_to, '') = ''`
    if (!count?.n) return 0
    const id = newId()
    const now = Date.now()
    // A name is no path. The folder is of the new owner from the start, so its name is free in the root of that person
    const wanted = safeName(`Files of ${leaver.name}`.replaceAll('\\', '_'))
    const name = await freeNameOf(db, { id, name: wanted, owner: heir, parent: null })
    const folder = { id, name, is_folder: true, owner: heir, created_at: now, updated: now }
    await db.create('drive/items', folder)
    // Raw SQL: it skips the validation, the hooks and the audit log. This is safe: only the folder changes, to one that
    // was just made, and the names are free in it. An attached file stays with its document
    await db.sql`UPDATE drive_items SET parent = ${id}
        WHERE owner = ${leaver.id} AND parent IS NULL AND COALESCE(attached_to, '') = '' AND id != ${id}`
    return count.n
}

/**
 * The items of the leaver in a folder of a third person. They stay there: that person must not lose a file out of the
 * own folder.
 */
async function countInFoldersOfOthers(db: Tx, leaver: string, heir: string) {
    const [count] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM drive_items AS i
        JOIN drive_items AS p ON p.id = i.parent
        WHERE i.owner = ${leaver} AND p.owner NOT IN (${leaver}, ${heir})`
    return count?.n ?? 0
}

// The answer goes into the audit entry of the delete
hooks.offboard.before(async ({ user, to, db }) => {
    if (to === null) return
    const itemsInFoldersOfOthers = await countInFoldersOfOthers(db, user.id, to.id)
    return { filesMoved: await gather(db, user, to.id), itemsInFoldersOfOthers }
})

/** The new owner is the owner of each tree of the leaver, and owns each item of the leaver. */
async function handOver(db: Tx, leaver: string, heir: string) {
    // Raw SQL, here and below: rows of `drive/access` are derived, and have no hook.
    // The owner of a tree has a row for each item of another person in it. That person is the new owner now
    await db.sql`UPDATE drive_access SET user = ${heir}
        WHERE user = ${leaver} AND share IS NULL AND role = 'owner'
            AND item NOT IN (SELECT id FROM drive_items WHERE owner = ${heir})`
    // A share that names the new owner on an own item says nothing. Not one that still gives an item of another person:
    // the new owner can have a folder in the tree of a third person
    // One row with all ids: they are read before the rows that the condition looks at are gone
    const [useless] = await db.sql<{
        ids: string
    }>`SELECT json_group_array(s.id) AS ids FROM drive_shares AS s
        WHERE s.user = ${heir} AND s.item IN (SELECT id FROM drive_items WHERE owner = ${heir})
            AND NOT EXISTS (
                SELECT 1 FROM drive_access AS a CROSS JOIN drive_items AS i ON i.id = a.item
                WHERE a.share = s.id AND i.owner != ${heir} AND NOT EXISTS (
                    SELECT 1 FROM drive_access AS o
                    WHERE o.user = ${heir} AND o.item = a.item AND o.share IS NULL
                )
            )`
    const ids = useless?.ids ?? '[]'
    await db.sql`DELETE FROM drive_access WHERE share IN (SELECT value FROM json_each(${ids}))`
    // Raw SQL: the share gives nothing that the ownership does not give
    await db.sql`DELETE FROM drive_shares WHERE id IN (SELECT value FROM json_each(${ids}))`
    // The new owner has a row as the owner of a tree for an item that is now an own one. It says nothing
    await db.sql`DELETE FROM drive_access
        WHERE user = ${heir} AND share IS NULL AND role = 'owner'
            AND item IN (SELECT id FROM drive_items WHERE owner = ${heir})`
    await db.sql`DELETE FROM drive_access WHERE user = ${leaver}`
}

/**
 * Closes the links that this person holds: nobody can see or close them after the delete. Raw SQL: it skips the
 * validation and the audit log, and only takes a right away.
 */
async function closeLinks(db: Tx, holder: string) {
    const [count] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM drive_share_links
        WHERE owner = ${holder} AND is_active = 1`
    await db.sql`UPDATE drive_share_links SET is_active = 0 WHERE owner = ${holder} AND is_active = 1`
    return count?.n ?? 0
}

hooks.offboard(async ({ user, to, db }) => {
    if (to !== null) await handOver(db, user.id, to.id)
    // The shares that gave this person an item end with the person. Raw SQL: it skips the hooks and the audit log, and
    // only takes a right away
    await db.sql`DELETE FROM drive_access WHERE user = ${user.id} AND share IS NOT NULL`
    await db.sql`DELETE FROM drive_shares WHERE user = ${user.id}`
    // No hook saw them go. A leaver who is a guest holds no share now
    await updateGuests(db, [user.id])
    // A new owner gets the open links, and can close them. With none, nobody holds the access of a link
    const linksClosed = to === null ? await closeLinks(db, user.id) : 0
    // The counters do not see a new owner of this delete
    if (to !== null) await jobs.enqueue('storage-recount', {}, { key: 'storage-recount' })
    return { linksClosed }
})
