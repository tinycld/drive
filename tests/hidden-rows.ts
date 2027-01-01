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

/** At most 10 items with a wrong row, from the database of the server below `temporary`. */
export function hiddenFaults(temporary: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return db.prepare(FAULTS).all()
    } finally {
        db.close()
    }
}
