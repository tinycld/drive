// Says which rows of `drive/access` do not agree with the tree: a row is hidden when its item is in the trash, by itself
// or by an item above it, and shown else. The jobs of a test must be done
import { globSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const FAULTS = `WITH RECURSIVE dead(id) AS (
        SELECT id FROM drive_items WHERE COALESCE(trashed_at, 0) != 0 AND COALESCE(trashed_root, '') = ''
        UNION
        SELECT i.id FROM dead CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = dead.id
        UNION
        SELECT i.id FROM dead CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:attached_to" ON i.attached_to = dead.id
    )
    SELECT i.name, a.hidden, count(*) AS n FROM drive_access AS a JOIN drive_items AS i ON i.id = a.item
    WHERE a.hidden != (a.item IN (SELECT id FROM dead))
    GROUP BY i.id, a.hidden LIMIT 10`

// The invariant of `server/tree.ts`: a row of a share that is not on the item is also on the item directly above
const ORPHANS = `SELECT i.name, a.share FROM drive_access AS a
    CROSS JOIN drive_items AS i ON i.id = a.item
    CROSS JOIN drive_shares AS s ON s.id = a.share
    WHERE s.item != a.item AND NOT EXISTS (
        SELECT 1 FROM drive_access AS p
        WHERE p.share = a.share AND p.item = COALESCE(NULLIF(i.attached_to, ''), i.parent)
    )
    LIMIT 10`

/** At most 10 rows of a share that the item above does not have. */
export function orphanRows(temporary: string) {
    return read(temporary, ORPHANS)
}

function read(temporary: string, sql: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return db.prepare(sql).all()
    } finally {
        db.close()
    }
}

/**
 * Gives an item a name that no write can give now, as an item of the old app can have. It writes the database of the
 * test server, past all hooks.
 */
export function forceName(temporary: string, id: string, name: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        db.prepare('UPDATE drive_items SET name = ? WHERE id = ?').run(name, id)
    } finally {
        db.close()
    }
}

/** At most 10 items with a wrong row, from the database of the server below `temporary`. */
export function hiddenFaults(temporary: string) {
    return read(temporary, FAULTS)
}
