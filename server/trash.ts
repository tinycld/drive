// The restore by the owner of the tree, and the delete for good. A move to the trash and a restore by the owner of an
// item are writes of `trashed_at` (`access-rows.ts`)
import { type Db, jobs, type ReadDb, type RpcContext, reject, type Tx } from 'ferrobase:server'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { packageAccessOf, requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { z } from 'zod'
import { isInTrash, placeOf } from './tree'

const DELETE = 'drive.delete-tree'
// The rows that one transaction deletes
const REMOVED_AT_ONCE = 100

type User = RpcContext['user']

// One answer for an item that does not exist and one that the user has no right to
const noItem = () => reject('no_such_item', 'This file does not exist.')

const FIELDS = ['owner', 'attached_to', 'trashed_at', 'trashed_root'] as const

/** The item, when the user owns it, its tree or the document that holds it. */
async function itemOfOwner(db: ReadDb, userId: string, itemId: string) {
    const account = await db.get('users', userId, { fields: ['disabled'] as const })
    if (account?.disabled !== false) return null
    const item = await db.get('drive/items', itemId, { fields: FIELDS })
    if (item === null) return null
    if (item.owner === userId) return item
    if ((await placeOf(db, itemId, { viaDocument: true })).owner === userId) return item
    if (!item.attached_to) return null
    const document = await db.get('drive/items', item.attached_to, { fields: ['owner'] as const })
    return document?.owner === userId ? item : null
}

export async function restoreItem(db: Db, user: User, itemId: string) {
    await requirePackageWrite({ db, reject }, user, 'drive')
    await db.transaction(async tx => {
        const item = await itemOfOwner(tx, user.id, itemId)
        if (item === null) throw noItem()
        if (!item.trashed_at || item.trashed_root) {
            throw reject('not_in_trash', 'This file is not in the trash.')
        }
        // With full authority: the rows that give this person the item are hidden. `itemOfOwner` is the check
        await tx.update('drive/items', itemId, { trashed_at: null })
        return null
    })
    return {}
}

export async function startDelete(
    db: Db,
    user: User,
    session: RpcContext['session'],
    itemId: string
) {
    await requirePackageWrite({ db, reject }, user, 'drive')
    if ((await itemOfOwner(db, user.id, itemId)) === null) throw noItem()
    if (!(await isInTrash(db, itemId))) {
        throw reject('not_in_trash', 'Move this to the trash first.')
    }
    const payload = { item: itemId, user: user.id, via: viaOf(session) }
    await jobs.enqueue(DELETE, payload, { key: `${DELETE}:${itemId}:${user.id}` })
    return {}
}

/**
 * The next items of the delete, the deepest first. An item goes away when it has the owner of the top item, or when it
 * is attached to a document that goes away. An item of another owner goes to the root of that owner, with the items of
 * that owner below it.
 */
function nextOf(tx: Tx, top: string, owner: string) {
    return tx.sql<{ id: string; act: 'delete' | 'move' }>`WITH RECURSIVE tree(id, depth) AS (
            SELECT ${top}, 0
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        ),
        deepest(id, depth) AS (SELECT id, MAX(depth) FROM tree GROUP BY id)
        SELECT d.id, CASE
                WHEN d.id = ${top} THEN 'delete'
                WHEN COALESCE(i.attached_to, '') != '' THEN
                    CASE WHEN i.attached_to IN (SELECT id FROM tree) THEN 'delete' ELSE 'move' END
                WHEN i.owner = ${owner} THEN 'delete'
                WHEN p.owner != i.owner THEN 'move'
            END AS act
        FROM deepest AS d CROSS JOIN drive_items AS i ON i.id = d.id LEFT JOIN drive_items AS p ON p.id = i.parent
        WHERE act IS NOT NULL
        ORDER BY d.depth DESC, d.id LIMIT ${REMOVED_AT_ONCE}`
}

const deleteArgs = z.object({
    item: z.string().min(1),
    user: z.string().min(1),
    via: z.enum(['api_token', 'impersonation', 'package']).nullable(),
})

type DeleteArgs = z.infer<typeof deleteArgs>

const entry = (args: DeleteArgs, id: string, verb: 'updated' | 'deleted', key: string) => ({
    key,
    verb,
    resourceType: 'drive/items',
    resourceId: id,
    actor: args.user,
    via: args.via,
})

/** One part of the delete: a move of one item of another owner, or rows of at most 100 items. */
async function deletePart(tx: Tx, args: DeleteArgs, owner: string, run: string) {
    const rows = await nextOf(tx, args.item, owner)
    const [first] = rows
    if (!first) return false
    if (first.act === 'move') {
        await tx.update('drive/items', first.id, {
            parent: null,
            trashed_at: null,
            trashed_root: null,
        })
        await auditEvent(tx, entry(args, first.id, 'updated', `${run}:${first.id}`))
        return true
    }
    const end = rows.findIndex(row => row.act === 'move')
    const ids = rows.slice(0, end < 0 ? rows.length : end).map(row => row.id)
    // The versions first: one item can have many, and they must not all go with it in one transaction
    const versions = await tx.find('drive/versions', {
        where: { item: { _in: ids } },
        fields: [] as const,
        limit: REMOVED_AT_ONCE,
    })
    if (versions.length > 0) {
        for (const version of versions) await tx.delete('drive/versions', version.id)
        return true
    }
    // An item that left the tree can still have the mark of one of these, until `drive.mark-tree` ran. The delete would
    // empty its `trashed_root`, and the item would then look like one that a person put in the trash. All items of the
    // tree below these are gone, so each such item is outside. Raw SQL: it skips the validation, the hooks and the
    // audit log, and takes off a copy of the mark of an item
    const marked = await tx.sql`UPDATE drive_items SET trashed_at = NULL, trashed_root = NULL
        WHERE id IN (
            SELECT id FROM drive_items WHERE trashed_root IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
                AND id NOT IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
            LIMIT ${REMOVED_AT_ONCE}
        ) RETURNING id`
    if (marked.length > 0) return true
    for (const id of ids) {
        await tx.delete('drive/items', id)
        await auditEvent(tx, entry(args, id, 'deleted', 'deleteForever'))
    }
    return true
}

jobs.define<DeleteArgs>(DELETE, async ({ payload, job, db }) => {
    const args = deleteArgs.parse(payload)
    await db.transaction(async tx => {
        // Each part asks again: the right of this person can end, and the item can leave the trash. Then what is left
        // stays in the trash
        if ((await packageAccessOf(tx, { id: args.user }, 'drive')) !== 'full') return null
        const top = await itemOfOwner(tx, args.user, args.item)
        if (top === null || !(await isInTrash(tx, args.item))) return null
        if (await deletePart(tx, args, top.owner, job.id)) await jobs.enqueue(DELETE, args)
        return null
    })
})
