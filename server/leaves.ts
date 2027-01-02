// The items of one list of `drive.moveTree` with nothing below them. All of them go to one folder, or to the trash, so
// one statement does the rows of all of them and no job is necessary. The rows are those that `takeRights`, `giveRights`,
// `hideTree` and `showItem` of `tree.ts` make for one such item
import type { Tx } from 'ferrobase:server'
import {
    grantsOf,
    insertRights,
    type Place,
    placeAbove,
    type Right,
    type Row,
    rightsFor,
} from './tree'

export interface ListItem {
    id: string
    name: string
    owner: string
    parent: string | null
    attached_to: string | null
    trashed_at: number | null
    trashed_root: string | null
}

const isOwnRoot = (item: ListItem) => Boolean(item.trashed_at) && !item.trashed_root

const idsOf = (items: readonly ListItem[]) => JSON.stringify(items.map(item => item.id))

/** The items of a list, in one statement. An id of no item gives none. */
export function itemsOf(db: Tx, ids: readonly string[]) {
    // Raw SQL: it only reads, for a check of server code
    return db.sql<ListItem>`SELECT id, name, owner, parent, attached_to, trashed_at, trashed_root FROM drive_items
        WHERE id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
}

/** The items with nothing below them. An attached file is not one: its rows follow its document. */
export async function leavesOf(db: Tx, items: readonly ListItem[]) {
    // Raw SQL: it only reads. The two filters have the indexes of `parent` and of `attached_to`
    const ids = idsOf(items)
    const held = await db.sql<{ id: string }>`SELECT parent AS id FROM drive_items
            WHERE parent IN (SELECT value FROM json_each(${ids}))
        UNION SELECT attached_to FROM drive_items WHERE attached_to IN (SELECT value FROM json_each(${ids}))`
    const full = new Set(held.map(row => row.id))
    return items.filter(item => !item.attached_to && !full.has(item.id))
}

/** The place of the items of `parent`. The root has no owner: there each item has its own tree. */
const placeIn = async (db: Tx, parent: string): Promise<Place> =>
    parent ? placeAbove(db, parent) : { owner: null, trashRoot: null }

/** The number of rows that a move of the leaves to `parent` takes away. */
export async function countLeavesLost(db: Tx, items: readonly ListItem[], parent: string) {
    const { owner } = await placeIn(db, parent)
    // Raw SQL: it only reads, and gives a number to server code
    const [found] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM drive_access AS a
        CROSS JOIN drive_items AS i ON i.id = a.item
        WHERE a.item IN (SELECT value FROM json_each(${idsOf(items)})) AND (
            (a.share IS NULL AND a.user IS NOT COALESCE(${owner}, i.owner))
            OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = a.share AND s.item != a.item
                AND NOT EXISTS (SELECT 1 FROM drive_access AS p WHERE p.item = ${parent} AND p.share = s.id))
        )`
    return Number(found?.n)
}

/** The number of rows that a move of the leaves to the trash hides. */
export async function countLeavesShown(db: Tx, items: readonly ListItem[]) {
    // Raw SQL: it only reads, and gives a number to server code
    const [found] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM drive_access
        WHERE hidden = 0 AND item IN (SELECT value FROM json_each(${idsOf(items)}))`
    return Number(found?.n)
}

export async function hideLeaves(db: Tx, items: readonly ListItem[]) {
    // Raw SQL: as in `hideTree`, for the rows of these items
    await db.sql`UPDATE drive_access SET hidden = 1
        WHERE hidden = 0 AND item IN (SELECT value FROM json_each(${idsOf(items)}))`
}

/** The rows of the leaves that are in `parent` now. */
export async function moveLeaves(db: Tx, items: readonly ListItem[], parent: string) {
    if (items.length === 0) return
    const above = await placeIn(db, parent)
    const { owner } = above
    const ids = idsOf(items)
    // Raw SQL: as in `takeRights`, for a validated move of these items
    await db.sql`DELETE FROM drive_access WHERE id IN (SELECT a.id FROM drive_access AS a
        CROSS JOIN drive_items AS i ON i.id = a.item
        WHERE a.item IN (SELECT value FROM json_each(${ids})) AND (
            (a.share IS NULL AND a.user IS NOT COALESCE(${owner}, i.owner))
            OR EXISTS (SELECT 1 FROM drive_shares AS s WHERE s.id = a.share AND s.item != a.item
                AND NOT EXISTS (SELECT 1 FROM drive_access AS p WHERE p.item = ${parent} AND p.share = s.id))
        ))`
    const grants: readonly Right[] = parent ? await grantsOf(db, parent) : []
    // Raw SQL: it only reads
    const held = await db.sql<Right & { item: string }>`SELECT item, share, user FROM drive_access
        WHERE item IN (SELECT value FROM json_each(${ids}))`
    const heldBy = Map.groupBy(held, row => row.item)
    const rows: Row[] = []
    for (const item of items) {
        const place = {
            owner: owner ?? item.owner,
            trashRoot: isOwnRoot(item) ? item.id : above.trashRoot,
        }
        rows.push(...rightsFor(item, place, grants, heldBy.get(item.id) ?? []))
    }
    await insertRights(db, rows)
    // A row that stayed can be hidden by an old trash, or the item is in the trash by itself
    const ofTrash = above.trashRoot === null ? items.filter(isOwnRoot) : items
    const hidden = JSON.stringify(ofTrash.map(item => item.id))
    // Raw SQL: as in `hideTree` and `showItem`, it skips the validation of `drive/access`, which has no hook. The mark
    // is a copy of the trash state of these validated items
    await db.sql`UPDATE drive_access SET hidden = item IN (SELECT value FROM json_each(${hidden}))
        WHERE item IN (SELECT value FROM json_each(${ids}))`
}
