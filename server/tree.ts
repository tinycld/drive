// The tree of items and the rows of `drive/access` that follow it. A row of an item comes from the item above it: the
// folder, or the document of an attached file. So a walk down that gives each item the rows of the one above it, the
// upper one first, is right at any time. Rows that a write takes away or hides go in that write.
//
// THE INVARIANT, true after each write: when an item has a row of a share that is not on the item itself, the item
// directly above it (the folder, or the document of an attached file) has a row of that share too. Each writer of
// `drive/access` must keep it. It gives: no item has a right of a share that is not above it, and when a move takes no
// row from the moved item itself, it takes none from the items below. A spread can be late, so a folder can lack the row
// that it must get: a move then takes that row away below it too, and the job, which goes by depth, gives it again.
//
// A row of the tree owner (no share) is not part of it: such a row names the owner of the tree of its item, and an item
// of that owner has none.
//
// Each walk down names the index of `parent` or of `attached_to`: with no `INDEXED BY` it reads the full table at each
// step (G215)
import { newId, type ReadDb, reject, type Tx } from 'ferrobase:server'
import { COPY_MARK } from '@tinycld/drive/shared/copy-mark'
import {
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_TRASH,
    sharedTooOften,
    type TreeWrite,
} from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'

// A row with this `trashed_at` is not in the trash, and only server code gives and takes the mark
export { COPY_MARK }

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

/** What an item takes from a row of the item above it. */
export type Right = Pick<Grant, 'share' | 'user' | 'group_id' | 'role' | 'can_write'>

export interface Place {
    /** The owner of the topmost item above this one, or of the item itself */
    owner: string | null
    /** The nearest item at or above this one that a person put in the trash */
    trashRoot: string | null
}

interface Step {
    id: string
    owner: string
    parent: string | null
    attached_to: string | null
    trashed_at: number | null
    trashed_root: string | null
}

interface Walk {
    /** Goes from an attached file to its document */
    viaDocument?: boolean
    /** A walk that meets this item refuses: the move would make a loop */
    moved?: string
}

/** What the items above an item say about it. */
export async function placeOf(
    db: Pick<Tx, 'sql'>,
    itemId: string,
    { viaDocument = false, moved = '' }: Walk
) {
    // Raw SQL: it only reads, for a check of server code. One statement: a read for each level of a deep tree takes too
    // long for a write of many items
    const document = viaDocument ? 1 : 0
    const steps = await db.sql<Step>`WITH RECURSIVE up(id, step) AS (
            SELECT ${itemId}, 0
            UNION ALL
            SELECT COALESCE(NULLIF(CASE WHEN ${document} THEN i.attached_to END, ''), i.parent), up.step + 1
                FROM up CROSS JOIN drive_items AS i ON i.id = up.id
                WHERE up.step < ${DEPTH_AT_MOST - 1}
        )
        SELECT i.id, i.owner, i.parent, i.attached_to, i.trashed_at, i.trashed_root
        FROM up CROSS JOIN drive_items AS i ON i.id = up.id ORDER BY up.step`
    const cycle = () =>
        reject('folder_cycle', 'You cannot move a folder into itself or into a folder inside it.', {
            field: 'parent',
        })
    let trashRoot: string | null = null
    let next = itemId
    for (const item of steps) {
        if (item.id === moved) throw cycle()
        if (item.trashed_at && !item.trashed_root) trashRoot ??= item.id
        next = (viaDocument && item.attached_to) || item.parent || ''
        if (!next) return { owner: item.owner, trashRoot } satisfies Place
    }
    if (next === moved) throw cycle()
    // An item above that does not exist
    if (steps.length < DEPTH_AT_MOST) return { owner: null, trashRoot } satisfies Place
    // With no end found, nothing says who owns the tree
    throw reject('folder_too_deep', 'The folders are too deep.', { field: 'parent' })
}

/**
 * The place of a written item. The walk starts above it: the deepest item that a folder can hold has one step more than
 * the limit of a walk.
 */
export async function placeOfWritten(
    db: Pick<Tx, 'sql'>,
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
export async function isInTrash(db: Pick<Tx, 'sql'>, itemId: string) {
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
 * The rows that an item does not have yet: those of the shares of the item above it, and one for the owner of the tree.
 * The owner of a folder between gets nothing: that person reads through a share, which can end.
 */
export function rightsFor(
    item: Item,
    { owner, trashRoot }: Place,
    above: readonly Right[],
    held: readonly Right[]
) {
    const shares = new Set(held.map(right => right.share))
    // A row with no share is the row of the tree owner, which comes from `owner`
    const rights: Right[] = above.filter(right => right.share && !shares.has(right.share))
    // The owner of the item needs no row of their own
    const hasOwnerRow = held.some(right => !right.share && right.user === owner)
    if (owner && owner !== item.owner && !hasOwnerRow) {
        rights.push({ share: null, user: owner, group_id: null, role: 'owner', can_write: true })
    }
    const isAttached = Boolean(item.attached_to)
    return rights.map(({ share, user, group_id, role, can_write }) => ({
        item: item.id,
        share,
        user,
        group_id,
        role: isAttached ? ('viewer' as const) : role,
        can_write: can_write && !isAttached,
        hidden: trashRoot !== null,
    }))
}

export type Row = ReturnType<typeof rightsFor>[number]

/** Gives an item of the database the rows that it does not have yet. Gives the number of new rows. */
export async function giveRights(db: Tx, item: Item, place: Place, above: readonly Right[]) {
    const rows = rightsFor(item, place, above, await grantsOf(db, item.id))
    for (const row of rows) await db.create('drive/access', row)
    return rows.length
}

/** The rows of the new items of a write, in one statement: one write for each row takes too long for a large write. */
export async function insertRights(db: Tx, rows: readonly Row[]) {
    if (rows.length === 0) return
    const values = JSON.stringify(rows.map(row => ({ id: newId(), ...row })))
    // Raw SQL: it skips the validation and the hooks of `drive/access`, which has no hook. This is safe: each row is a
    // copy of a row of a validated share, or the row of the owner of the tree
    await db.sql`INSERT INTO drive_access (id, item, share, user, group_id, role, can_write, hidden)
        SELECT value ->> 'id', value ->> 'item', value ->> 'share', value ->> 'user', value ->> 'group_id',
            value ->> 'role', value ->> 'can_write', value ->> 'hidden'
        FROM json_each(${values})`
}

/** The owner of the tree that holds the items of the folder `parent`: in the root, the owner of the item. */
export async function ownerOfTree(
    db: Pick<Tx, 'sql'>,
    parent: string | null | undefined,
    own: string
) {
    return parent ? ((await placeOf(db, parent, {})).owner ?? own) : own
}

/** The owner of the tree before a move and after it. */
export interface Owners {
    before: string
    after: string
}

/** Above this number of rows of the owner of a tree, the walk starts at the folder and not at the rows. */
const FEW_OWNER_ROWS = 1_000

/**
 * An item at or below `top` has a row as an item of the tree of `user`. A person with few such rows is asked from the
 * rows up, so the size of `top` does not count. Each editor of a folder adds such rows, so a person can have very many:
 * then the walk goes down from `top`, and other folders do not count.
 */
export async function hasOwnerRows(
    db: Pick<Tx, 'sql'>,
    user: string,
    top: string,
    { attachedToo }: { attachedToo: boolean }
) {
    const all = attachedToo ? 1 : 0
    // Raw SQL, here and below: it only reads
    const [held] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM (
            SELECT 1 FROM drive_access WHERE user = ${user} AND share IS NULL LIMIT ${FEW_OWNER_ROWS + 1}
        )`
    if (Number(held?.n) > FEW_OWNER_ROWS) {
        const below = await db.sql`WITH RECURSIVE tree(id) AS (
                SELECT ${top}
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                    WHERE ${all} OR COALESCE(i.attached_to, '') = ''
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
                    WHERE ${all}
            )
            SELECT 1 AS found FROM tree
                CROSS JOIN drive_access AS a INDEXED BY "ix_drive_access:item,share" ON a.item = tree.id
                WHERE a.share IS NULL AND a.user = ${user} LIMIT 1`
        return below.length > 0
    }
    // `UNION`, so a folder above many items is walked one time
    const found = await db.sql`WITH RECURSIVE up(id) AS (
            SELECT a.item FROM drive_access AS a CROSS JOIN drive_items AS i ON i.id = a.item
                WHERE a.user = ${user} AND a.share IS NULL AND (${all} OR COALESCE(i.attached_to, '') = '')
            UNION
            SELECT COALESCE(NULLIF(i.attached_to, ''), i.parent) FROM up CROSS JOIN drive_items AS i ON i.id = up.id
                WHERE COALESCE(NULLIF(i.attached_to, ''), i.parent) IS NOT NULL
        )
        SELECT 1 AS found FROM up WHERE id = ${top} LIMIT 1`
    return found.length > 0
}

/**
 * A move of an item to `parent` takes a row away. A share that gives the item a row from above stays only when `parent`
 * has a row of it: by the invariant, an item below has such a row only when the item itself has it. A row of the tree
 * owner says nothing about the items above it, so a new owner of the tree asks for all of them.
 */
async function takesAway(
    db: Pick<Tx, 'sql'>,
    itemId: string,
    parent: string,
    { before, after }: Owners
) {
    // Raw SQL: it only reads
    const lost = await db.sql`SELECT 1 AS found FROM drive_access AS a
        CROSS JOIN drive_shares AS s ON s.id = a.share
        WHERE a.item = ${itemId} AND s.item != ${itemId} AND NOT EXISTS (
            SELECT 1 FROM drive_access AS p WHERE p.item = ${parent} AND p.share = a.share
        ) LIMIT 1`
    if (lost.length > 0) return true
    return before !== after && (await hasOwnerRows(db, before, itemId, { attachedToo: true }))
}

/**
 * The number of rows that a move of an item to `parent` takes away, at most `atMost`: the rows of a share that is neither
 * on an item in the moved tree nor on `parent`, and the rows of another tree owner. `skipped` are folders that leave the
 * tree before this move.
 */
export async function countLost(
    db: Pick<Tx, 'sql'>,
    itemId: string,
    parent: string,
    owners: Owners,
    atMost: number,
    skipped: readonly string[] = []
) {
    if (!(await takesAway(db, itemId, parent, owners))) return 0
    // Raw SQL: it only reads, and gives a number to server code
    const [found] = await db.sql<{ n: number }>`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
                AND i.id NOT IN (SELECT value FROM json_each(${JSON.stringify(skipped)}))
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        )
        SELECT count(*) AS n FROM (
            SELECT 1 FROM drive_access AS a WHERE a.item IN (SELECT id FROM tree) AND (
                (a.share IS NULL AND a.user IS NOT ${owners.after})
                OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = a.share
                    AND s.item NOT IN (SELECT id FROM tree) AND NOT EXISTS (
                        SELECT 1 FROM drive_access AS p WHERE p.item = ${parent} AND p.share = s.id
                    ))
            ) LIMIT ${atMost}
        )`
    return Number(found?.n)
}

/** The rows that the moves of one write of a person took away and hid. The bounds count them together. */
export interface Changed {
    lost: number
    hidden: number
}

/**
 * Takes away the rows of a moved item and of all below it that the new place does not give. With `changed`, a person is
 * the writer, and a write that takes too many rows is refused.
 */
export async function takeRights(
    db: Tx,
    itemId: string,
    parent: string,
    owners: Owners,
    changed: Changed | null
) {
    // With no row to take away, there is no walk, no count and no bound
    if (!(await takesAway(db, itemId, parent, owners))) return
    if (changed) {
        const left = MOST_SHARED_IN_A_MOVE - changed.lost
        const lost = await countLost(db, itemId, parent, owners, left + 1)
        if (lost > left) throw tooMany('move', MOST_SHARED_IN_A_MOVE)
        changed.lost += lost
    }
    // Raw SQL: it skips the validation and the hooks of `drive/access`, which has no hook. The rows are copies of the
    // shares and of the tree, and the move that ends them is a validated write
    await db.sql`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        )
        DELETE FROM drive_access WHERE item IN (SELECT id FROM tree) AND (
            (share IS NULL AND user IS NOT ${owners.after})
            OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = drive_access.share
                AND s.item NOT IN (SELECT id FROM tree) AND NOT EXISTS (
                    SELECT 1 FROM drive_access AS p WHERE p.item = ${parent} AND p.share = s.id
                ))
        )`
}

/** The number of rows that a move of an item to the trash hides, at most `atMost` (-1: all). */
export async function countShown(db: Pick<Tx, 'sql'>, itemId: string, atMost: number) {
    // Raw SQL: it only reads, and gives a number to server code
    const [found] = await db.sql<{ n: number }>`WITH RECURSIVE tree(id) AS (
            SELECT ${itemId}
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE COALESCE(i.attached_to, '') = ''
            UNION
            SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
        )
        SELECT count(*) AS n FROM (
            SELECT 1 FROM drive_access WHERE hidden = 0 AND item IN (SELECT id FROM tree) LIMIT ${atMost}
        )`
    return Number(found?.n)
}

export const tooMany = (write: TreeWrite, most: number) =>
    reject('too_many_shared_items', sharedTooOften(write, { moreThan: most }))

/** Hides the rows of a tree that is in the trash now, so no person but the owner of an item reads it. */
export async function hideTree(db: Tx, itemId: string, changed: Changed | null) {
    if (changed) {
        const left = MOST_SHARED_IN_A_TRASH - changed.hidden
        const hidden = await countShown(db, itemId, left + 1)
        if (hidden > left) throw tooMany('trash', MOST_SHARED_IN_A_TRASH)
        changed.hidden += hidden
    }
    // Raw SQL: it skips the validation and the hooks of `drive/access`, which has no hook. The mark is a copy of the
    // trash of one validated, audited write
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

/** Shows the rows of one item that left the trash. The items below get theirs from `drive.mark-tree`, in parts. */
export async function showItem(db: Tx, itemId: string) {
    // Raw SQL: as in `hideTree`, for the restore of one validated write
    await db.sql`UPDATE drive_access SET hidden = 0 WHERE hidden = 1 AND item = ${itemId}`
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
    // Raw SQL: it only reads, for a job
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
