// A free name for an item in its folder. The root has one name space for each owner. One writer runs at a time, so a
// hook sees each earlier name
import { reject, type Tx } from 'ferrobase:server'
import { freeName, numberedBase } from '@tinycld/drive/shared/name'

interface Item {
    id: string
    name: string
    owner: string
    parent?: string | null
}

export async function freeNameOf(db: Tx, { id, name, owner, parent }: Item) {
    const base = numberedBase(name)
    // `)` comes after `(`, so the range has the numbered forms of the name and no other
    const end = `${base.slice(0, -1)})`
    // An item that a person put in the trash does not hold its name: a restore gives it a free one. The value 1 of
    // `trashed_at` is a WebDAV copy that runs, which holds its name
    // Raw SQL: it only reads names, for a check of server code. Two selects, so that each one finds its names in the index: with `OR`, SQLite reads each item of the folder
    const rows = parent
        ? await db.sql<{ name: string }>`SELECT name FROM drive_items
                WHERE parent = ${parent} AND name = ${name} AND id != ${id}
                AND (trashed_at IS NULL OR trashed_at = 1 OR trashed_root IS NOT NULL)
            UNION ALL SELECT name FROM drive_items
                WHERE parent = ${parent} AND name >= ${base} AND name < ${end} AND id != ${id}
                AND (trashed_at IS NULL OR trashed_at = 1 OR trashed_root IS NOT NULL)`
        : await db.sql<{ name: string }>`SELECT name FROM drive_items
                WHERE owner = ${owner} AND parent IS NULL AND name = ${name} AND id != ${id}
                AND (trashed_at IS NULL OR trashed_at = 1 OR trashed_root IS NOT NULL)
            UNION ALL SELECT name FROM drive_items
                WHERE owner = ${owner} AND parent IS NULL AND name >= ${base} AND name < ${end} AND id != ${id}
                AND (trashed_at IS NULL OR trashed_at = 1 OR trashed_root IS NOT NULL)`
    const free = freeName(name, new Set(rows.map(row => row.name)))
    if (free === null) {
        throw reject('name_taken', 'There are too many files with this name here.', {
            field: 'name',
        })
    }
    return free
}
