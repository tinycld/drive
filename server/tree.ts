// The tree of items and the rows of `drive/access` that follow it. A row of an item comes from the item above it: the
// folder, or the document of an attached file. So a walk down that gives each item the rows of the one above it, the
// upper one first, is right at any time. Rows that a write takes away go in that write.
//
// Each raw SQL statement here changes `drive/access`, whose rows are copies of validated shares and of the tree. That
// skips the validation and the hooks of `drive/access`, which has no hook.
//
// Each walk down names the index of `parent` or of `attached_to`: with no `INDEXED BY` it reads the full table at each
// step (G215)
import { type ReadDb, reject, type Tx } from 'ferrobase:server'
import { canWrite } from '@tinycld/drive/shared/roles'
import { RIGHTS_AT_MOST, TOO_MANY_MOVED, TOO_MANY_TRASHED } from './limits'

const ROWS_AT_ONCE = 200
const DEPTH_AT_MOST = 256

/** The rows of one item, in pages: a limit would leave a person out. */
export async function grantsOf(db: ReadDb, itemId: string) {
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

export type Grant = Awaited<ReturnType<typeof grantsOf>>[number]

export interface Place {
    /** The owner of the topmost item above this one, or of the item itself */
    owner: string | null
    /** The nearest item at or above this one that a person put in the trash */
    trashRoot: string | null
}

const PLACE_FIELDS = ['owner', 'parent', 'attached_to', 'trashed_at', 'trashed_root'] as const

interface Walk {
    /** Goes from an attached file to its document */
    viaDocument?: boolean
    /** A walk that meets this item refuses: the move would make a loop */
    moved?: string
}

/** What the items above an item say about it. */
export async function placeOf(
    db: ReadDb,
    itemId: string,
    { viaDocument = false, moved = '' }: Walk
) {
    let id = itemId
    let trashRoot: string | null = null
    for (let step = 0; step < DEPTH_AT_MOST; step += 1) {
        if (id === moved) {
            throw reject(
                'folder_cycle',
                'You cannot move a folder into itself or into a folder inside it.',
                { field: 'parent' }
            )
        }
        const item = await db.get('drive/items', id, { fields: PLACE_FIELDS })
        if (item === null) return { owner: null, trashRoot } satisfies Place
        if (item.trashed_at && !item.trashed_root) trashRoot ??= id
        const above = (viaDocument && item.attached_to) || item.parent
        if (!above) return { owner: item.owner, trashRoot } satisfies Place
        id = above
    }
    // With no end found, nothing says who owns the tree
    throw reject('folder_too_deep', 'The folders are too deep.', { field: 'parent' })
}

/**
 * The place of a written item. The walk starts above it: the deepest item that a folder can hold has one step more than
 * the limit of a walk.
 */
export async function placeOfWritten(
    db: ReadDb,
    item: Item & {
        parent?: string | null
        trashed_at?: number | null
        trashed_root?: string | null
    }
): Promise<Place> {
    const source = item.attached_to || item.parent
    const above = source
        ? await placeOf(db, source, { viaDocument: true })
        : { owner: item.owner ?? null, trashRoot: null }
    const isOwnRoot = Boolean(item.trashed_at) && !item.trashed_root
    return isOwnRoot ? { ...above, trashRoot: item.id } : above
}

/** The item is in the trash, by itself or by a folder above it. The marks of the items below can be late. */
export async function isInTrash(db: ReadDb, itemId: string) {
    return (await placeOf(db, itemId, { viaDocument: true })).trashRoot !== null
}

export async function hasChildren(db: ReadDb, itemId: string) {
    for (const field of ['parent', 'attached_to'] as const) {
        const found = await db.find('drive/items', {
            where: { [field]: { _eq: itemId } },
            fields: [] as const,
            limit: 1,
        })
        if (found.length > 0) return true
    }
    return false
}

interface Item {
    id: string
    owner?: string
    attached_to?: string | null
}

/**
 * Gives an item the rows that it does not have yet: those of the shares of the item above it, and one for the owner of
 * the tree. The owner of a folder between gets nothing: that person reads through a share, which can end. Gives the
 * number of new rows.
 */
export async function giveRights(
    db: Tx,
    item: Item,
    { owner, trashRoot }: Place,
    above: readonly Grant[],
    // An item of this write has no row yet, so there is nothing to read
    isNew = false
) {
    // A row with no share is the row of the tree owner, which comes from `owner`
    const wanted = above.filter(grant => grant.share)
    const held = isNew ? [] : await grantsOf(db, item.id)
    const shares = new Set(held.map(grant => grant.share))
    const rows = wanted.filter(grant => !shares.has(grant.share))
    // The owner of the item needs no row of their own
    const hasOwnerRow = held.some(grant => !grant.share && grant.user === owner)
    if (owner && owner !== item.owner && !hasOwnerRow) {
        rows.push({
            id: '',
            _version: 0,
            share: null,
            user: owner,
            group_id: null,
            role: 'owner',
            can_write: true,
        })
    }
    const isAttached = Boolean(item.attached_to)
    for (const { share, user, group_id, role, can_write } of rows) {
        await db.create('drive/access', {
            item: item.id,
            share,
            user,
            group_id,
            role: isAttached ? 'viewer' : role,
            can_write: can_write && !isAttached,
            hidden: trashRoot !== null,
        })
    }
    return rows.length
}

/**
 * Takes away the rows of a moved item and of all below it that the new place does not give: the rows of a share that is
 * neither in the moved tree nor above it now, and the rows of another tree owner. With `isBounded`, a person is the
 * writer, and a write that is too large is refused.
 */
export async function takeRights(
    db: Tx,
    itemId: string,
    parent: string,
    owner: string,
    isBounded: boolean
) {
    // The owner row of the item itself counts too, so an item with no row of another place has nothing below either
    const outside = await db.sql`SELECT 1 AS found FROM drive_access AS a WHERE a.item = ${itemId}
        AND (a.share IS NULL OR NOT EXISTS (
            SELECT 1 FROM drive_shares AS s WHERE s.id = a.share AND s.item = ${itemId}
        )) LIMIT 1`
    if (outside.length === 0) return
    if (isBounded) {
        const over = await db.sql`WITH RECURSIVE tree(id) AS (
                SELECT ${itemId}
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                    WHERE COALESCE(i.attached_to, '') = ''
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
            ),
            above(id) AS (
                SELECT ${parent}
                UNION
                SELECT p.parent FROM above CROSS JOIN drive_items AS p ON p.id = above.id WHERE p.parent IS NOT NULL
            )
            SELECT 1 AS found FROM drive_access AS a WHERE a.item IN (SELECT id FROM tree) AND (
                (a.share IS NULL AND a.user IS NOT ${owner})
                OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = a.share
                    AND s.item NOT IN (SELECT id FROM tree) AND s.item NOT IN (SELECT id FROM above))
            ) LIMIT 1 OFFSET ${RIGHTS_AT_MOST}`
        if (over.length > 0) throw reject('too_many_shared_items', TOO_MANY_MOVED)
    }
    await db.sql`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        ),
        above(id) AS (
            SELECT ${parent}
            UNION
            SELECT p.parent FROM above CROSS JOIN drive_items AS p ON p.id = above.id WHERE p.parent IS NOT NULL
        )
        DELETE FROM drive_access WHERE item IN (SELECT id FROM tree) AND (
            (share IS NULL AND user IS NOT ${owner})
            OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = drive_access.share
                AND s.item NOT IN (SELECT id FROM tree) AND s.item NOT IN (SELECT id FROM above))
        )`
}

/** Hides the rows of a tree that is in the trash now, so no person but the owner of an item reads it. */
export async function hideTree(db: Tx, itemId: string, isBounded: boolean) {
    if (isBounded) {
        const over = await db.sql`WITH RECURSIVE tree(id) AS (
                SELECT ${itemId}
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                    WHERE COALESCE(i.attached_to, '') = ''
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
            )
            SELECT 1 AS found FROM drive_access WHERE hidden = 0 AND item IN (SELECT id FROM tree)
            LIMIT 1 OFFSET ${RIGHTS_AT_MOST}`
        if (over.length > 0) throw reject('too_many_shared_items', TOO_MANY_TRASHED)
    }
    await db.sql`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        )
        UPDATE drive_access SET hidden = 1 WHERE hidden = 0 AND item IN (SELECT id FROM tree)`
}

/** Shows the rows of a tree that left the trash. It does not go into an item that a person put there by itself. */
export async function showTree(db: Tx, itemId: string) {
    await db.sql`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
                AND NOT (i.trashed_at IS NOT NULL AND i.trashed_root IS NULL)
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
                WHERE NOT (i.trashed_at IS NOT NULL AND i.trashed_root IS NULL)
        )
        UPDATE drive_access SET hidden = 0 WHERE hidden = 1 AND item IN (SELECT id FROM tree)`
}

export interface Cursor {
    depth: number
    id: string
}

interface Below {
    id: string
    depth: number
    /** The item that gives the marks of the trash, or '' */
    mark: string
    mark_at: number | null
    owner: string
    parent: string | null
    attached_to: string | null
    trashed_at: number | null
    trashed_root: string | null
}

export const PAGE = ROWS_AT_ONCE

/**
 * The next items of a tree after `after`, the upper ones first. `mark` is the nearest item at or above each one that a
 * person put in the trash, and `rootMark` is that of the root.
 */
export function pageBelow(db: Tx, root: string, rootMark: string, after: Cursor) {
    return db.sql<Below>`WITH RECURSIVE tree(id, depth, mark) AS (
            SELECT ${root}, 0, ${rootMark}
            UNION ALL
            SELECT i.id, tree.depth + 1,
                CASE WHEN i.trashed_at IS NOT NULL AND i.trashed_root IS NULL THEN i.id ELSE tree.mark END
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
            UNION ALL
            SELECT i.id, tree.depth + 1,
                CASE WHEN i.trashed_at IS NOT NULL AND i.trashed_root IS NULL THEN i.id ELSE tree.mark END
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        )
        SELECT t.id, t.depth, t.mark, m.trashed_at AS mark_at, i.owner, i.parent, i.attached_to, i.trashed_at,
            i.trashed_root
        FROM tree AS t CROSS JOIN drive_items AS i ON i.id = t.id LEFT JOIN drive_items AS m ON m.id = t.mark
        WHERE t.depth > ${after.depth} OR (t.depth = ${after.depth} AND t.id > ${after.id})
        ORDER BY t.depth, t.id LIMIT ${ROWS_AT_ONCE}`
}

export const roleRow = (role: Grant['role']) => ({ role, can_write: canWrite(role) })
