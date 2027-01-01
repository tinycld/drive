// The own items whose parent the user cannot read: after an offboard, or when the share of an editor ended. No live
// query can say this (a rule of a client filter has no "not exists"), so My Files asks the server for their ids
import type { ReadDb, Tx } from 'ferrobase:server'

export const STRAYS_AT_MOST = 500

/**
 * The ids, ordered. It starts from the different parents of the own items, not from each item. Each read of a table
 * uses an index, which a test checks with `EXPLAIN QUERY PLAN`. `db` must have full authority.
 */
export async function strayItemsOf(db: ReadDb & Pick<Tx, 'sql'>, userId: string) {
    // One more, to know if there are more
    const most = STRAYS_AT_MOST + 1
    const account = await db.get('users', userId, { fields: ['role'] as const })
    // A guest gets nothing from a group: no membership has an empty user
    const memberId = account?.role === 'guest' ? '' : userId
    // Raw SQL: it only reads ids of own items
    const rows = await db.sql<{ id: string }>`WITH parents(id) AS MATERIALIZED (
            SELECT DISTINCT parent FROM drive_items INDEXED BY "ix_drive_items:owner,parent,name"
            WHERE owner = ${userId} AND parent IS NOT NULL
        ),
        closed(id) AS MATERIALIZED (
            SELECT p.id FROM parents AS p
            CROSS JOIN drive_items AS f ON f.id = p.id
            WHERE f.owner != ${userId}
                AND NOT EXISTS (
                    SELECT 1 FROM drive_access AS a INDEXED BY "ix_drive_access:user,item"
                    WHERE a.user = ${userId} AND a.item = p.id AND a.hidden = 0)
                AND NOT EXISTS (
                    SELECT 1 FROM group_members AS m
                    CROSS JOIN drive_access AS g INDEXED BY "ix_drive_access:item,share"
                        ON g.item = p.id AND g.group_id = m.group_id
                    WHERE m.user = ${memberId} AND g.hidden = 0)
        )
        SELECT i.id FROM closed AS c
        CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:owner,parent,name"
            ON i.owner = ${userId} AND i.parent = c.id
        WHERE i.attached_to IS NULL AND COALESCE(i.trashed_at, 0) = 0
        ORDER BY i.id LIMIT ${most}`
    return {
        ids: rows.slice(0, STRAYS_AT_MOST).map(row => row.id),
        isCut: rows.length > STRAYS_AT_MOST,
    }
}
