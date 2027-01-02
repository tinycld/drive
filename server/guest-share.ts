// What a share gives a guest for whom no admin set a level of drive. Each write that such a guest can do asks here. Only
// a row of `drive/access` of a share counts. An item that the guest owns from an earlier time, as a member, is not shared
// with them, and nor is the row of the owner of a tree, which each item in the tree has. It has no hook, and from `ferrobase:server` it imports only types, so `version-calls.ts` can import it
import type { ReadDb } from 'ferrobase:server'
import type { ShareCheck, ShareChecks } from '@tinycld/core/server/pkgaccess'

// Also of the item of a row of the guest alone: a guest gets nothing from a group
async function hasAccess(
    db: ReadDb,
    userId: string,
    item: unknown,
    { write, hiddenToo = false }: { write: boolean; hiddenToo?: boolean }
) {
    if (typeof item !== 'string' || !item) return false
    const rows = await db.find('drive/access', {
        where: {
            item: { _eq: item },
            user: { _eq: userId },
            share: { _is_null: false },
            ...(write && { can_write: { _eq: true } }),
            ...(!hiddenToo && { hidden: { _eq: false } }),
        },
        fields: [] as const,
        limit: 1,
    })
    return rows.length > 0
}

/**
 * The guest has an editor share of the item, or of a folder or a document above it. With `hiddenToo`, an item that is
 * in the trash counts, and one of a WebDAV copy that runs
 */
export const mayChange = (db: ReadDb, userId: string, item: unknown, { hiddenToo = false } = {}) =>
    hasAccess(db, userId, item, { write: true, hiddenToo })

/** As `mayChange` for each item. With `hiddenToo`, an item that is in the trash by now counts. */
export async function mayChangeAll(
    db: ReadDb,
    userId: string,
    items: readonly string[],
    { hiddenToo }: { hiddenToo: boolean }
) {
    for (const item of items) {
        if (!(await hasAccess(db, userId, item, { write: true, hiddenToo }))) return false
    }
    return true
}

const optional = (row: Readonly<Record<string, unknown>>, field: string) =>
    field in row ? row[field] : null

// A new item is below a folder or a document with an editor share, and never in the root. Hidden rows too, for the items
// of a WebDAV copy: the hook of the create refuses each other folder that is hidden (`access-rows.ts`)
const createsBelow: ShareCheck = async (row, { user, db }) => {
    const above = [optional(row, 'parent'), optional(row, 'attached_to')].filter(Boolean)
    for (const item of above) {
        if (!(await mayChange(db, user.id, item, { hiddenToo: true }))) return false
    }
    return above.length > 0
}

// Hidden rows too: those of a WebDAV copy that runs are hidden. The update rule of an item refuses each other hidden item
const changesItem: ShareCheck = (row, { user, db }) =>
    mayChange(db, user.id, row.id, { hiddenToo: true })

const changesItemOfRow: ShareCheck = (row, { user, db }) => mayChange(db, user.id, row.item)

// The star and the last view of the guest. A viewer has them too: they change nothing of the item
const isOwnState: ShareCheck = async (row, { user, db }) =>
    row.user === user.id && (await hasAccess(db, user.id, row.item, { write: false }))

// A guest leaves a share. The row is read, so that the answer is that of the stored share
const isOwnShare: ShareCheck = async (row, { user, db }) => {
    const share = await db.get('drive/shares', String(row.id), { fields: ['user'] as const })
    return share?.user === user.id
}

/** For `guardPackageWrites`. A write with no function here is closed to a guest. */
export const driveShares: ShareChecks = {
    'drive/items': { create: createsBelow, update: changesItem, delete: changesItem },
    'drive/shares': { delete: isOwnShare },
    'drive/item_state': { create: isOwnState, update: isOwnState, delete: isOwnState },
    'drive/versions': { update: changesItemOfRow },
}
