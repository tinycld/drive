// The rows of `drive/access`, and the checks of a write that a rule cannot make. A rule for "can write the parent, also
// through a group" needs two join steps.
import { hooks, reject, type Tx } from 'ferrobase:server'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'

const ROWS_AT_ONCE = 200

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

hooks.before('drive/items', 'update', async ({ record, old, user, authority, db }) => {
    if (authority !== 'user' || !record.parent || record.parent === old.parent) return
    // With no caller, nothing says who writes
    if (user === null) throw noFolder()
    await requireFolder(db, user.id, record.parent)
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
    const person = await db.get('users', record.user, { fields: ['disabled'] as const })
    if (person?.disabled !== false) {
        throw reject('share_disabled_user', 'You cannot share with this person.', {
            field: 'user',
        })
    }
})

/** The rows of one item, in pages: a limit would leave a person out. */
async function grantsOf(db: Tx, itemId: string) {
    const read = (after: string) =>
        db.find('drive/access', {
            where: { item: { _eq: itemId }, id: { _gt: after } },
            fields: ['share', 'user', 'group_id', 'role', 'can_write'] as const,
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
 * Gives a new item the rows of its folder, or of its document for an attached file, which no row lets anybody write.
 * The owner of that folder or document reaches the item too.
 */
async function inherit(
    db: Tx,
    item: { id: string; owner?: string },
    sourceId: string,
    isAttached: boolean
) {
    const source = await db.get('drive/items', sourceId, { fields: ['owner'] as const })
    if (source === null) return
    const grants = await grantsOf(db, sourceId)
    const isOwnerRow = (grant: (typeof grants)[number]) => !grant.share && grant.role === 'owner'
    // The owner of the item needs no row of their own
    const rows = grants.filter(grant => !(isOwnerRow(grant) && grant.user === item.owner))
    const hasSourceOwner = rows.some(grant => isOwnerRow(grant) && grant.user === source.owner)
    if (source.owner && source.owner !== item.owner && !hasSourceOwner) {
        rows.push({
            id: '',
            _version: 0,
            share: null,
            user: source.owner,
            group_id: null,
            role: 'owner',
            can_write: true,
        })
    }
    for (const { share, user, group_id, role, can_write } of rows) {
        await db.create('drive/access', {
            item: item.id,
            share,
            user,
            group_id,
            role: isAttached ? 'viewer' : role,
            can_write: can_write && !isAttached,
        })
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
