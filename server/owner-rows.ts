// Apart from tree.ts, with no value import of server code, so a unit test can run both forms on the same trees
import type { Tx } from 'ferrobase:server'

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
    // `few` is a parameter so that a test can take each form
    { attachedToo, few = FEW_OWNER_ROWS }: { attachedToo: boolean; few?: number }
) {
    const all = attachedToo ? 1 : 0
    // Raw SQL, here and below: it only reads
    const [held] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM (
            SELECT 1 FROM drive_access WHERE user = ${user} AND share IS NULL LIMIT ${few + 1}
        )`
    if (Number(held?.n) > few) {
        // The item above an item is its document when it has one, else its folder, as in the walk up. So the walk goes
        // through each attached item, and `attachedToo` says only if the item of a row that counts can be one
        const below = await db.sql`WITH RECURSIVE tree(id) AS (
                SELECT ${top}
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                    WHERE COALESCE(i.attached_to, '') = ''
                UNION
                SELECT i.id FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = tree.id
            )
            SELECT 1 AS found FROM tree
                CROSS JOIN drive_access AS a INDEXED BY "ix_drive_access:item,share" ON a.item = tree.id
                CROSS JOIN drive_items AS i ON i.id = a.item
                WHERE a.share IS NULL AND a.user = ${user} AND (${all} OR COALESCE(i.attached_to, '') = '') LIMIT 1`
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
