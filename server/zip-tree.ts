// The tree of a folder as the rows of a zip: the tree of now, without the trash, without a WebDAV copy that runs and
// without attached files. A user gets only what that user can read
import { type Db, log, type ReadDb, type Tx } from 'ferrobase:server'
import { COPY_MARK } from '@tinycld/drive/shared/copy-mark'
import {
    ZIP_BYTES_AT_MOST,
    ZIP_DEPTH_AT_MOST,
    ZIP_ENTRIES_AT_MOST,
    zipTooLarge,
} from '@tinycld/drive/shared/limits'
import { planZip, type ZipEntry } from '@tinycld/drive/shared/zip-plan'
import { roleOn } from './access'
import { isInTrash } from './tree'

type TreeDb = ReadDb & Pick<Tx, 'sql'> & Pick<Db, 'transaction'>

interface Found {
    id: string
    name: string
    parent: string | null
    is_folder: number
    file: string | null
    size: number
    updated: number | null
    depth: number
}

export type Zip = { name: string; entries: ZipEntry[] } | { refusal: string }

const READ_AT_ONCE = 100

// Raw SQL: both statements only read, for a check of server code. One statement for a full tree, in the order of the
// depth, so that a folder comes before its items. The walk names the index of `parent` (G215)
async function rowsIn(db: Pick<Tx, 'sql'>, root: string): Promise<Found[] | null> {
    const [counted] = await db.sql<{ n: number }>`WITH RECURSIVE tree(id, depth) AS (
            SELECT ${root}, 0
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE tree.depth <= ${ZIP_DEPTH_AT_MOST} AND COALESCE(i.attached_to, '') = ''
                    AND (i.trashed_at IS NULL OR (i.trashed_at != ${COPY_MARK} AND COALESCE(i.trashed_root, '') != ''))
        )
        SELECT count(*) AS n FROM (SELECT 1 FROM tree LIMIT ${ZIP_ENTRIES_AT_MOST + 2})`
    // The count has the root too
    if (Number(counted?.n) > ZIP_ENTRIES_AT_MOST + 1) return null
    return db.sql<Found>`WITH RECURSIVE tree(id, depth) AS (
            SELECT ${root}, 0
            UNION ALL
            SELECT i.id, tree.depth + 1
                FROM tree CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = tree.id
                WHERE tree.depth <= ${ZIP_DEPTH_AT_MOST} AND COALESCE(i.attached_to, '') = ''
                    AND (i.trashed_at IS NULL OR (i.trashed_at != ${COPY_MARK} AND COALESCE(i.trashed_root, '') != ''))
            ORDER BY 2
        )
        SELECT i.id, i.name, i.parent, i.is_folder, i.file, i.size, i.updated, tree.depth
            FROM tree CROSS JOIN drive_items AS i ON i.id = tree.id
            WHERE tree.depth > 0
            ORDER BY tree.depth
            LIMIT ${ZIP_ENTRIES_AT_MOST}`
}

// One transaction, so that the count and the rows are of one state. It holds the other writes only for the time of two
// reads of at most `ZIP_ENTRIES_AT_MOST` rows
const rowsBelow = (db: TreeDb, root: string) => db.transaction(tx => rowsIn(tx, root))

/** The entries of the rows. One line of the log for all rows with no folder: a tree can have thousands of them. */
function planned(root: string, rows: Found[]) {
    let count = 0
    const entries = planZip(root, rows.map(toZipRow), () => {
        count += 1
    })
    if (count > 0) log.error('drive.zip', 'rows_without_folder', { count, folder: root })
    return entries
}

/** The rows that `reads` gives, without all below a row that it does not give. */
async function readableOnly(root: string, rows: Found[], reads: ReadableIds) {
    const readable = new Set<string>()
    for (let from = 0; from < rows.length; from += READ_AT_ONCE) {
        const ids = rows.slice(from, from + READ_AT_ONCE).map(row => row.id)
        for (const id of await reads(ids)) readable.add(id)
    }
    const kept = new Set([root])
    return rows.filter(row => {
        const isKept = readable.has(row.id) && kept.has(String(row.parent))
        if (isKept) kept.add(row.id)
        return isKept
    })
}

type ReadableIds = (ids: string[]) => Promise<string[]>

function refusalOf(rows: Found[]) {
    if (rows.some(row => row.depth > ZIP_DEPTH_AT_MOST)) return zipTooLarge('depth')
    const bytes = rows.reduce((sum, row) => sum + (row.is_folder ? 0 : row.size), 0)
    return bytes > ZIP_BYTES_AT_MOST ? zipTooLarge('bytes') : null
}

const toZipRow = ({ is_folder, parent, ...row }: Found) => ({
    ...row,
    parent: parent ?? '',
    isFolder: Boolean(is_folder),
})

/** The zip of the items of a folder. */
export async function zipOfFolder(
    db: TreeDb,
    folder: { id: string; name: string },
    reads?: ReadableIds
): Promise<Zip> {
    const below = await rowsBelow(db, folder.id)
    if (below === null) return { refusal: zipTooLarge('entries') }
    const rows = reads ? await readableOnly(folder.id, below, reads) : below
    const refusal = refusalOf(rows)
    if (refusal) return { refusal }
    return { name: folder.name, entries: planned(folder.id, rows) }
}

/**
 * The zip of a folder or a file for a user, with the rules of that user. Null: no such item for the user, or one that is
 * in the trash. `db` must have full authority.
 */
export async function zipOfUser(
    db: TreeDb & { as(user: { id: string; role: string }): ReadDb },
    userId: string,
    itemId: string
): Promise<Zip | null> {
    // Null also for a user who is disabled or gone
    if ((await roleOn(db, { id: userId }, itemId)) === null) return null
    const account = await db.get('users', userId, { fields: ['role'] as const })
    // Server code has full authority, so the field is there
    if (!account?.role) return null
    const own = db.as({ id: userId, role: account.role })
    const item = await own.get('drive/items', itemId, {
        fields: ['name', 'is_folder', 'file', 'size', 'updated'] as const,
    })
    if (item === null || (await isInTrash(db, itemId))) return null
    if (item.is_folder) {
        return zipOfFolder(db, { id: itemId, name: item.name }, async ids => {
            const rows = await own.find('drive/items', {
                where: { id: { _in: ids } },
                fields: ['id'] as const,
                limit: ids.length,
            })
            return rows.map(row => row.id)
        })
    }
    if (item.size > ZIP_BYTES_AT_MOST) return { refusal: zipTooLarge('bytes') }
    const row = { id: itemId, name: item.name, parent: '', isFolder: false }
    const file = { file: item.file ?? null, updated: item.updated ?? null }
    return { name: item.name, entries: planZip('', [{ ...row, ...file }]) }
}
