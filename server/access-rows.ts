// The rows of `drive/access`, and the checks of a write that a rule cannot make. A rule for "can write the parent, also
// through a group" needs two join steps.
import { hooks, reject, type Tx } from 'ferrobase:server'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'

const ROWS_AT_ONCE = 200
const DEPTH_AT_MOST = 256

const noFolder = () => reject('no_such_folder', 'This folder does not exist.', { field: 'parent' })
const noItem = () => reject('no_such_item', 'This file does not exist.', { field: 'attached_to' })

// One answer for an item that does not exist and one that the user cannot write
async function requireFolder(db: Tx, userId: string, folderId: string) {
    const role = await roleOn(db, { id: userId }, folderId)
    if (role === null || !canWrite(role)) throw noFolder()
    const folder = await db.get('drive/items', folderId, { fields: ['is_folder'] as const })
    if (!folder?.is_folder) throw noFolder()
}

async function requireDocument(db: Tx, userId: string, itemId: string) {
    const role = await roleOn(db, { id: userId }, itemId)
    if (role === null || !canWrite(role)) throw noItem()
}

hooks.before('drive/items', 'create', async ({ record, user, authority, db }) => {
    if (authority !== 'user') return
    // With no caller (`db.as` in a job), the create rule holds `owner` to the user of the write
    const writer = user?.id ?? record.owner
    // With no owner, the validation refuses the record
    if (!writer) return
    record.created_by = writer
    if (record.parent) await requireFolder(db, writer, record.parent)
    if (record.attached_to) await requireDocument(db, writer, record.attached_to)
})

// A `before` hook and not `beforeCommit`: it sees the tree as it is before this move, also after other moves of the same
// write. At the end of a write, two moves can each look correct
hooks.before('drive/items', 'update', async ({ record, old, user, authority, db }) => {
    if ((record.parent || null) === (old.parent || null)) return
    if (authority === 'user') {
        // With no caller, nothing says who writes
        if (user === null) throw noFolder()
        if (record.parent) await requireFolder(db, user.id, record.parent)
    }
    // For each authority: no code may detach a tree
    if (record.parent) await treeOwner(db, record.parent, { moved: record.id })
    if (authority === 'user' && user) await keepInTree(db, user.id, record, old)
})

// Here and not in a guard: a guard reads as the user, who cannot see that another user is disabled
hooks.before('drive/shares', 'create', async ({ record, user, authority, db }) => {
    if (authority !== 'user') return
    const item = await db.get('drive/items', record.item, { fields: ['owner'] as const })
    const writer = user?.id ?? item?.owner
    record.created_by = writer ?? null
    // The create rule refuses each other writer. A refusal here would tell them about the item
    if (item === null || item.owner !== writer || !record.user) return
    if (record.user === item.owner) {
        throw reject('share_with_owner', 'This person owns the file already.', { field: 'user' })
    }
    const fields = ['disabled', 'deleted'] as const
    const person = await db.get('users', record.user, { fields })
    // One answer for an unknown, a deleted and a disabled person
    if (person === null || person.disabled !== false || person.deleted !== false) {
        throw reject('share_disabled_user', 'This person cannot get a share.', { field: 'user' })
    }
})

/** The rows of one item, in pages: a limit would leave a person out. */
async function grantsOf(db: Tx, itemId: string) {
    const read = (after: string) =>
        db.find('drive/access', {
            where: { item: { _eq: itemId }, id: { _gt: after } },
            fields: ['share', 'user', 'group_id', 'role', 'can_write', 'hidden'] as const,
            orderBy: [{ field: 'id', direction: 'asc' }],
            limit: ROWS_AT_ONCE,
        })
    const grants = await read('')
    let page = grants
    while (page.length === ROWS_AT_ONCE) {
        page = await read(String(page.at(-1)?.id))
        grants.push(...page)
    }
    return grants
}

/**
 * The owner of the topmost folder above the item, or of the item itself. With `viaDocument`, the walk goes from an
 * attached file to its document. A walk that meets `moved` refuses: the move would make a loop.
 */
async function treeOwner(db: Tx, itemId: string, { viaDocument = false, moved = '' } = {}) {
    let id = itemId
    for (let step = 0; step < DEPTH_AT_MOST; step += 1) {
        if (id === moved) {
            throw reject(
                'folder_cycle',
                'You cannot move a folder into itself or into a folder inside it.',
                { field: 'parent' }
            )
        }
        const fields = ['owner', 'parent', 'attached_to'] as const
        const item = await db.get('drive/items', id, { fields })
        if (item === null) return null
        const above = (viaDocument && item.attached_to) || item.parent
        if (!above) return item.owner
        id = above
    }
    // With no end found, nothing says who owns the tree
    throw reject('folder_too_deep', 'The folders are too deep.', { field: 'parent' })
}

/**
 * Gives a new item the shares of its folder, or of its document for an attached file, which no row lets anybody write.
 * The owner of the topmost folder reaches the item too. The owner of a folder between gets nothing: that person reads
 * through a share, which can end.
 */
async function inherit(
    db: Tx,
    item: { id: string; owner?: string },
    sourceId: string,
    isAttached: boolean
) {
    const owner = await treeOwner(db, sourceId, { viaDocument: true })
    const grants = await grantsOf(db, sourceId)
    // A row with no share is the row of the tree owner, which comes from `treeOwner`
    const rows = grants.filter(grant => grant.share)
    // The owner of the item needs no row of their own
    if (owner && owner !== item.owner) {
        rows.push({
            id: '',
            _version: 0,
            share: null,
            user: owner,
            group_id: null,
            role: 'owner',
            can_write: true,
            hidden: false,
        })
    }
    for (const { share, user, group_id, role, can_write, hidden } of rows) {
        await db.create('drive/access', {
            item: item.id,
            share,
            user,
            group_id,
            role: isAttached ? 'viewer' : role,
            can_write: can_write && !isAttached,
            hidden,
        })
    }
}

/** An item below the folder, at any depth, has another owner. The walk stops at the first one. */
async function holdsOthers(db: Tx, folderId: string, ownerId: string) {
    // `UNION`, so the walk also ends in a loop of folders
    const found = await db.sql`WITH RECURSIVE below(id, owner) AS (
            SELECT id, owner FROM drive_items WHERE parent = ${folderId}
            UNION
            SELECT i.id, i.owner FROM drive_items AS i JOIN below ON i.parent = below.id
        )
        SELECT 1 AS found FROM below WHERE owner != ${ownerId} LIMIT 1`
    return found.length > 0
}

/**
 * A move keeps an item in the tree of its owner: only the owner of the item takes it to the tree of another person, and
 * a folder goes there only with items of that owner.
 */
async function keepInTree(
    db: Tx,
    userId: string,
    item: { id: string; parent?: string | null },
    old: { owner?: string; parent?: string | null; is_folder?: boolean }
) {
    // An item in the root is the top of its own tree
    const ownerAt = (parent: string | null | undefined) =>
        parent ? treeOwner(db, parent) : Promise.resolve(old.owner)
    const before = await ownerAt(old.parent)
    const after = await ownerAt(item.parent)
    if (userId !== old.owner) {
        // The root is a tree of the item owner, which only that person chooses
        if (!item.parent || after !== before) throw noFolder()
    } else if (old.is_folder && after !== before && (await holdsOthers(db, item.id, userId))) {
        throw reject(
            'folder_has_others_items',
            'This folder has files of other people. Move them out first.',
            { field: 'parent' }
        )
    }
}

// In the order of the changes, so a folder has its rows before an item of the same write reads them
hooks.beforeCommit('drive/items', async ({ changes, db }) => {
    for (const { operation, record } of changes) {
        if (operation !== 'create' || record === null) continue
        const sourceId = record.attached_to || record.parent
        if (sourceId) await inherit(db, record, sourceId, Boolean(record.attached_to))
    }
})

hooks.beforeCommit('drive/shares', async ({ changes, db }) => {
    for (const { operation, record, old } of changes) {
        // A delete needs nothing: the rows of the share go with it
        if (record === null) continue
        const { id, item, user, group_id, role } = record
        const can_write = canWrite(role)
        if (operation === 'create') {
            await db.create('drive/access', {
                item,
                share: id,
                user,
                group_id,
                role,
                can_write,
            })
        } else if (role !== old?.role) {
            // Raw SQL: the share can have a row for each item of a large folder. It skips the checks and the hooks of
            // `drive/access`. This is safe: the two values come from the share, which was validated, and
            // `drive/access` has no hook. A row of an attached file never changes
            await db.sql`UPDATE drive_access SET role = ${role}, can_write = ${can_write}
                WHERE share = ${id} AND item NOT IN (
                    SELECT id FROM drive_items WHERE attached_to IS NOT NULL AND attached_to != ''
                )`
        }
    }
})
