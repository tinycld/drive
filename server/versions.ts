// The versions of a file, for server code of drive and of its peers (`@tinycld/drive/server/versions`). It is a pure
// module: from `ferrobase:server` it imports only types. It checks no access: the caller does that before.
import type { Db, ReadDb, Tx } from 'ferrobase:server'
import { mimeOf } from '@tinycld/drive/shared/mime'
import type { VersionEditor } from '@tinycld/drive/shared/retention'
import { copyStoredFiles, type Files } from './copy-file'

export type { VersionEditor }

const ATTEMPTS = 3

const ITEM_FIELDS = ['name', 'owner', 'file'] as const

/** `db` needs full authority. */
export interface VersionServer {
    db: Db
    files: Files
    /** Less than `COPY_BYTES_AT_MOST`, for a test */
    copyBytesAtMost?: number
}

export interface VersionInput {
    item: string
    source: 'upload' | 'user' | 'auto'
    label?: string
    by: string | null
    editors?: readonly VersionEditor[]
    /** A file with the editor state of the content, which no record holds */
    state?: string
}

export interface VersionItem {
    id: string
    name: string
    owner: string
    file: string | null
}

export interface Copy {
    id: string
    size: number
    type: string
}

/** Why nothing was written: no such item, copies over `COPY_BYTES_AT_MOST`, or a file that changed at each try. */
export type NotCopied = 'no_item' | 'too_large' | 'changed'

async function readItem(db: ReadDb, id: string): Promise<VersionItem | null> {
    const row = await db.get('drive/items', id, { fields: ITEM_FIELDS })
    return row === null ? null : { id, name: row.name, owner: row.owner, file: row.file ?? null }
}

async function deleteCopies(files: Files, copies: readonly Copy[]) {
    for (const { id } of copies) await files.delete(id)
}

/**
 * Copies the files that `sourcesOf` names, then runs `write` in one transaction, which gives each copy a record. A copy
 * takes time, so the file of the item can change before the transaction: then all starts again.
 */
export async function writeWithCopies<T>(
    { db, files, copyBytesAtMost }: VersionServer,
    itemId: string,
    sourcesOf: (item: VersionItem) => readonly string[],
    write: (tx: Tx, item: VersionItem, copies: readonly Copy[]) => Promise<T>
): Promise<{ done: T } | { refused: NotCopied }> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        const before = await readItem(db, itemId)
        if (before === null) return { refused: 'no_item' }
        const copies = await copyStoredFiles(files, sourcesOf(before), copyBytesAtMost)
        if (copies === null) return { refused: 'too_large' }
        try {
            const result = await db.transaction(async tx => {
                const now = await readItem(tx, itemId)
                if (now?.file !== before.file) return null
                return { done: await write(tx, now, copies) }
            })
            if (result !== null) return result
        } catch (error) {
            await deleteCopies(files, copies)
            throw error
        }
        await deleteCopies(files, copies)
    }
    return { refused: 'changed' }
}

/** Whether the newest version was made of this file of the item. */
export async function newestHolds(db: ReadDb, itemId: string, file: string | null) {
    return (await newestVersion(db, itemId))?.source_file === file
}

export async function newestVersion(db: ReadDb, itemId: string) {
    const [row] = await db.find('drive/versions', {
        where: { item: { _eq: itemId } },
        fields: ['number', 'source_file', 'source', 'label'] as const,
        orderBy: [{ field: 'number', direction: 'desc' }],
        limit: 1,
    })
    return row
}

export async function addVersion(
    tx: Tx,
    item: VersionItem,
    copy: Copy,
    version: Omit<VersionInput, 'item'> & { of: string }
): Promise<string> {
    const { source, label, by, editors, state, of } = version
    const row = await tx.create('drive/versions', {
        item: item.id,
        number: ((await newestVersion(tx, item.id))?.number ?? 0) + 1,
        file: copy.id,
        state: state ?? null,
        size: copy.size,
        mime_type: mimeOf(item.name, copy.type),
        source,
        label: label || null,
        owner: item.owner,
        created_by: by,
        editors: editors ? [...editors] : [],
        created_at: Date.now(),
        source_file: of,
    })
    return row.id
}

const isStorageFull = (error: unknown) =>
    error instanceof Error && 'reason' in error && error.reason === 'storage_full'

/**
 * Keeps the content of now as a version. An automatic version of a file that the newest version holds already is skipped,
 * so a job that runs again makes no second one. With no room for the owner of the item, the error of the limit goes on.
 */
export async function keepContent(
    server: VersionServer,
    input: VersionInput,
    check: (tx: Tx) => Promise<void> = async () => undefined
): Promise<{ version: string } | { skipped: 'no_file' | 'same_file' | NotCopied }> {
    const isKept = async (db: ReadDb, file: string | null) =>
        input.source === 'auto' && (await newestHolds(db, input.item, file))
    const item = await readItem(server.db, input.item)
    if (!item?.file) return { skipped: 'no_file' }
    if (await isKept(server.db, item.file)) return { skipped: 'same_file' }

    const result = await writeWithCopies(
        server,
        input.item,
        now => (now.file ? [now.file] : []),
        async (tx, now, [copy]) => {
            await check(tx)
            if (!copy || !now.file) return { skipped: 'no_file' as const }
            // Another run came between. The server removes the copy, which no record holds, after a day
            if (await isKept(tx, now.file)) return { skipped: 'same_file' as const }
            return { version: await addVersion(tx, now, copy, { ...input, of: now.file }) }
        }
    )
    return 'done' in result ? result.done : { skipped: result.refused }
}

/** `keepContent` for code with no person to tell: with no room, it skips the version. */
export async function keepVersion(server: VersionServer, input: VersionInput) {
    try {
        return await keepContent(server, input)
    } catch (error) {
        if (!isStorageFull(error)) throw error
        return { skipped: 'no_room' as const }
    }
}

/** The choice of the item, else that of the organization. Only an `auto` version depends on it. `db` needs full authority. */
export async function autoVersionsOn(db: ReadDb, itemId: string): Promise<boolean> {
    const item = await db.get('drive/items', itemId, { fields: ['auto_versions'] as const })
    if (item === null) return false
    if (item.auto_versions) return item.auto_versions === 'on'
    const [setting] = await db.find('core/settings', {
        where: { app: { _eq: 'drive' }, name: { _eq: 'auto_versions_default' } },
        fields: ['value'] as const,
        limit: 1,
    })
    return setting?.value === true
}
