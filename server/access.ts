// The role of a user on an item, for server code of drive and of its peers (`@tinycld/drive/server/access`). It has no
// hook, and from `ferrobase:server` it imports only a type, so a peer can import it.
import type { ReadDb } from 'ferrobase:server'
// By the package name: a relative import of `shared/` from server code makes the file server code, which the app refuses
import { type ItemRole, strongestRole } from '@tinycld/drive/shared/roles'

export type { ItemRole }

// A filter takes at most 100 values
const GROUPS_AT_ONCE = 100
const GRANTS_AT_ONCE = 200

async function ownRoles(db: ReadDb, userId: string, itemId: string) {
    const rows = await db.find('drive/access', {
        where: { item: { _eq: itemId }, user: { _eq: userId }, hidden: { _eq: false } },
        fields: ['role'] as const,
        limit: GRANTS_AT_ONCE,
    })
    return rows.map(row => row.role)
}

async function groupRoles(db: ReadDb, userId: string, itemId: string) {
    const roles: ItemRole[] = []
    let after = ''
    for (;;) {
        const seats = await db.find('group_members', {
            where: { user: { _eq: userId }, id: { _gt: after } },
            fields: ['group_id'] as const,
            orderBy: [{ field: 'id', direction: 'asc' }],
            limit: GROUPS_AT_ONCE,
        })
        if (seats.length === 0) return roles
        const rows = await db.find('drive/access', {
            where: {
                item: { _eq: itemId },
                group_id: { _in: seats.map(seat => seat.group_id) },
                hidden: { _eq: false },
            },
            fields: ['role'] as const,
            limit: GRANTS_AT_ONCE,
        })
        roles.push(...rows.map(row => row.role))
        if (seats.length < GROUPS_AT_ONCE) return roles
        after = String(seats.at(-1)?.id)
    }
}

/**
 * As `mayReadPackage('drive')` of the read rules: only a row of the level `none` refuses, and it does not bind an owner
 * or an admin. Not `packageAccessOf`, which also gives `none` for a guest with no row, who reads what is shared.
 */
async function isRefused(db: ReadDb, userId: string, role: string | undefined) {
    if (role === 'owner' || role === 'admin') return false
    const rows = await db.find('core/org_pkg_access', {
        where: { user: { _eq: userId }, pkg: { _eq: 'drive' }, access: { _eq: 'none' } },
        fields: [] as const,
        limit: 1,
    })
    return rows.length > 0
}

/**
 * The strongest role of the user on one item, or null: no right, no such item, a user who is disabled or gone, or one
 * with the level `none` in drive. `db` must have full authority. The role of the user comes from `users`: server code
 * can hold an old one.
 */
export async function roleOn(
    db: ReadDb,
    user: { readonly id: string },
    itemId: string
): Promise<ItemRole | null> {
    const account = await db.get('users', user.id, { fields: ['role', 'disabled'] as const })
    if (account?.disabled !== false || (await isRefused(db, user.id, account.role))) return null
    const item = await db.get('drive/items', itemId, { fields: ['owner'] as const })
    if (item === null) return null
    if (item.owner === user.id) return 'owner'
    const direct = await ownRoles(db, user.id, itemId)
    // A guest gets nothing from a group
    const isGuest = account.role === 'guest'
    const byGroup = isGuest ? [] : await groupRoles(db, user.id, itemId)
    return strongestRole([...direct, ...byGroup])
}
