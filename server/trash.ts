// The restore by the owner of the tree, and the delete for good. A move to the trash and a restore by the owner of an
// item are writes of `trashed_at` (`access-rows.ts`)
import {
    cron,
    type Db,
    jobs,
    type ReadDb,
    type RpcContext,
    reject,
    type Tx,
} from 'ferrobase:server'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { packageAccessOf, requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { foreignSharedTooOften, MOST_SHARED_IN_A_MOVE } from '@tinycld/drive/shared/limits'
import { z } from 'zod'
import { COPY_MARK, countLost, isInTrash, placeOf } from './tree'

const DELETE = 'drive.delete-tree'
// The rows that one transaction deletes
const REMOVED_AT_ONCE = 100
// The shares that one transaction deletes. One write that ends the last share of about 1,000 guests is too slow for
// its hooks (`package-guests.ts`)
const SHARES_REMOVED_AT_ONCE = 200

type User = RpcContext['user']

// One answer for an item that does not exist and one that the user has no right to
const noItem = () => reject('no_such_item', 'This file does not exist.')

const FIELDS = ['owner', 'attached_to', 'trashed_at', 'trashed_root'] as const

/** The item, and what the user is to it: the owner of it or of its tree, or of the document that holds it. */
async function rightsOn(db: ReadDb & Pick<Tx, 'sql'>, userId: string, itemId: string) {
    const account = await db.get('users', userId, { fields: ['disabled'] as const })
    if (account?.disabled !== false) return null
    const item = await db.get('drive/items', itemId, { fields: FIELDS })
    if (item === null) return null
    const ofTree =
        item.owner === userId || (await placeOf(db, itemId, { viaDocument: true })).owner === userId
    const document = item.attached_to
        ? await db.get('drive/items', item.attached_to, { fields: ['owner'] as const })
        : null
    const ofDocument = document?.owner === userId
    return ofTree || ofDocument ? { ...item, ofTree, ofDocument } : null
}

const notInTrash = (message: string) => reject('not_in_trash', message)

/** The item is a WebDAV copy that runs, or is in one. An item below can have no mark yet. */
async function isOfCopy(db: ReadDb & Pick<Tx, 'sql'>, itemId: string) {
    const { trashRoot } = await placeOf(db, itemId, { viaDocument: true })
    if (!trashRoot) return false
    const root = await db.get('drive/items', trashRoot, { fields: ['trashed_at'] as const })
    return root?.trashed_at === COPY_MARK
}

export async function restoreItem(db: Db, user: User, itemId: string) {
    await requirePackageWrite({ db, reject }, user, 'drive')
    await db.transaction(async tx => {
        const item = await rightsOn(tx, user.id, itemId)
        if (!item?.ofTree) throw noItem()
        if (!item.trashed_at || item.trashed_root || item.trashed_at === COPY_MARK) {
            throw notInTrash('This file is not in the trash.')
        }
        // With full authority: the rows that give this person the item are hidden. `rightsOn` is the check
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
    const item = await rightsOn(db, user.id, itemId)
    if (item === null) throw noItem()
    // The owner of a document deletes an image that is attached to it at any time
    const isTooEarly = !item.ofDocument && !(await isInTrash(db, itemId))
    if (isTooEarly || (await isOfCopy(db, itemId)))
        throw notInTrash('Move this to the trash first.')
    // Before anything is deleted: each move of a folder of another person must fit in one write
    const moves = await nextOf(db, itemId, item.owner, 'move', -1)
    const folders = moves.filter(move => !move.attached).map(move => move.id)
    for (const move of moves) {
        if (!move.attached && (await isTooLarge(db, move, folders))) {
            throw reject('too_many_shared_items', foreignSharedTooOften)
        }
    }
    const payload = { item: itemId, user: user.id, via: viaOf(session) }
    await jobs.enqueue(DELETE, payload, { key: `${DELETE}:${itemId}:${user.id}` })
    return {}
}

interface Next {
    id: string
    owner: string
    /** 1 for an attached file, whose rights a move does not change */
    attached: number
    act: 'delete' | 'move'
}

/**
 * The next items of the delete, the deepest first, at most `limit` (-1: all). An item goes away when it has the owner
 * of the top item, or when it is attached to a document that goes away. An item of another owner goes to the root of
 * that owner, with the items of that owner below it.
 */
function nextOf(
    db: Pick<Tx, 'sql'>,
    top: string,
    owner: string,
    only: 'move' | null,
    limit: number
) {
    // Raw SQL: it only reads, for server code that has checked the right of the user on the top item
    return db.sql<Next>`WITH RECURSIVE tree(id, depth) AS (
            SELECT ${top}, 0
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        ),
        deepest(id, depth) AS (SELECT id, MAX(depth) FROM tree GROUP BY id)
        SELECT d.id, i.owner, COALESCE(i.attached_to, '') != '' AS attached, CASE
                WHEN d.id = ${top} THEN 'delete'
                WHEN COALESCE(i.attached_to, '') != '' THEN
                    CASE WHEN i.attached_to IN (SELECT id FROM tree) THEN 'delete' ELSE 'move' END
                WHEN i.owner = ${owner} THEN 'delete'
                WHEN p.owner != i.owner THEN 'move'
            END AS act
        FROM deepest AS d CROSS JOIN drive_items AS i ON i.id = d.id LEFT JOIN drive_items AS p ON p.id = i.parent
        WHERE act IS NOT NULL AND (${only} IS NULL OR act = ${only})
        ORDER BY d.depth DESC, d.id LIMIT ${limit}`
}

/** The move of this folder to the root of its owner takes more rows away than one write can. */
async function isTooLarge(
    db: Pick<Tx, 'sql'>,
    folder: Pick<Next, 'id' | 'owner'>,
    skipped: readonly string[]
) {
    const most = MOST_SHARED_IN_A_MOVE
    const before = (await placeOf(db, folder.id, {})).owner ?? folder.owner
    const owners = { before, after: folder.owner }
    return (await countLost(db, folder.id, '', owners, most + 1, skipped)) > most
}

const deleteArgs = z.object({
    item: z.string().min(1),
    // The person who deletes. Null: the job of each night, for the rows of a copy that `dav` left
    user: z.string().min(1).nullable(),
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

/** Says in the audit log why the delete stopped at this folder. What is left stays in the trash. */
const stopped = (args: DeleteArgs, id: string, run: string) => ({
    ...entry(args, id, 'updated', `${run}:stopped`),
    metadata: { delete_stopped: 'too_many_shared_items' },
})

/** One part of the delete: a move of one item of another owner, or rows of at most 100 items. */
async function deletePart(
    tx: Tx,
    args: DeleteArgs,
    owner: string,
    run: string,
    onMove: (id: string) => void
) {
    const rows = await nextOf(tx, args.item, owner, null, REMOVED_AT_ONCE)
    const [first] = rows
    if (!first) return false
    if (first.act === 'move') {
        // The deepest go first, so no folder of a third person is below this one now
        if (!first.attached && (await isTooLarge(tx, first, []))) {
            await auditEvent(tx, stopped(args, first.id, run))
            return false
        }
        onMove(first.id)
        // Only the place: the hook of the move takes the marks of the folder above off, and keeps those of an item that
        // its owner put in the trash
        await tx.update('drive/items', first.id, { parent: null })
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
    // Then the shares, which the delete of an item would take all in one write
    const shares = await tx.find('drive/shares', {
        where: { item: { _in: ids } },
        fields: [] as const,
        limit: SHARES_REMOVED_AT_ONCE,
    })
    if (shares.length > 0) {
        for (const share of shares) await tx.delete('drive/shares', share.id)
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

/**
 * The owner of the item of the delete, or null when the delete has no right to go on. Each part asks again: the right of
 * the person can end, and the item can leave the trash. Then what is left stays.
 */
async function ownerToDelete(tx: Tx, { item, user }: DeleteArgs) {
    // No person asks, so no right of a person counts. Only the mark does
    if (user === null) {
        const left = await tx.get('drive/items', item, {
            fields: ['owner', 'trashed_at'] as const,
        })
        return left?.trashed_at === COPY_MARK ? left.owner : null
    }
    if ((await packageAccessOf(tx, { id: user }, 'drive')) !== 'full') return null
    const top = await rightsOn(tx, user, item)
    if (top === null) return null
    if (!top.ofDocument && !(await isInTrash(tx, item))) return null
    return top.owner
}

jobs.define<DeleteArgs>(DELETE, async ({ payload, job, db }) => {
    const args = deleteArgs.parse(payload)
    let moving = ''
    try {
        await db.transaction(async tx => {
            const owner = await ownerToDelete(tx, args)
            if (owner === null) return null
            const note = (id: string) => {
                moving = id
            }
            if (await deletePart(tx, args, owner, job.id, note)) {
                await jobs.enqueue(DELETE, args)
            }
            return null
        })
    } catch (error) {
        // A move within the bound can still be too slow. It would be at each try, so the delete stops here
        const isTimeout = error instanceof Error && 'code' in error && error.code === 'hook_timeout'
        if (!moving || !isTimeout) throw error
        await auditEvent(db, stopped(args, moving, job.id))
    }
})

// `dav` deletes the rows of a copy that failed, as the user. It cannot when the user is disabled or has no full access
// now, and then no person sees or deletes these rows
const SWEEP = 'drive.sweep-copies'
// A copy that runs is younger than this
const LEFT_AFTER_MS = 24 * 60 * 60 * 1000
// The rows that one night gives to the delete. The next night takes the rest
const SWEPT_AT_ONCE = 500

jobs.define(SWEEP, async ({ db }) => {
    const left = await db.find('drive/items', {
        where: { trashed_at: { _eq: COPY_MARK }, created_at: { _lt: Date.now() - LEFT_AFTER_MS } },
        fields: [] as const,
        limit: SWEPT_AT_ONCE,
    })
    for (const { id } of left) {
        const args: DeleteArgs = { item: id, user: null, via: null }
        await jobs.enqueue(DELETE, args, { key: `${DELETE}:${id}:left` })
    }
})

cron.schedule(SWEEP, '40 3 * * *', SWEEP)
