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
    // Raw SQL: it only reads names, for a check of server code. Two selects, so that each one finds its names in the index: with `OR`, SQLite reads each item of the folder
    const rows = parent
        ? await db.sql<{ name: string }>`SELECT name FROM drive_items
                WHERE parent = ${parent} AND name = ${name} AND id != ${id}
            UNION ALL SELECT name FROM drive_items
                WHERE parent = ${parent} AND name >= ${base} AND name < ${end} AND id != ${id}`
        : await db.sql<{ name: string }>`SELECT name FROM drive_items
                WHERE owner = ${owner} AND parent IS NULL AND name = ${name} AND id != ${id}
            UNION ALL SELECT name FROM drive_items
                WHERE owner = ${owner} AND parent IS NULL AND name >= ${base} AND name < ${end} AND id != ${id}`
    const free = freeName(name, new Set(rows.map(row => row.name)))
    if (free === null) {
        throw reject('name_taken', 'There are too many files with this name here.', {
            field: 'name',
        })
    }
    return free
}
