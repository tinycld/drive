// What `drive.replaceFile`, `drive.snapshot` and `drive.restoreVersion` do (`rpc.ts`). It is a pure module: from
// `ferrobase:server` it imports only types. So a test can run the functions with a smaller copy limit, or make a write
// between a copy and its transaction (`drivestub` in `tests/fixtures`).
import type { ReadDb, RpcContext, reject as rejectOfServer, Tx } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { LABEL_CHARS } from '@tinycld/drive/shared/limits'
import { mimeOf } from '@tinycld/drive/shared/mime'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { mayChange } from './guest-share'
import {
    addVersion,
    type Copy,
    keepContent,
    type NotCopied,
    newestVersion,
    type VersionItem,
    type VersionServer,
    writeWithCopies,
} from './versions'

/** `db` needs full authority. */
export interface CallServer extends VersionServer {
    reject: typeof rejectOfServer
}

type User = RpcContext['user']

// One answer for an item that does not exist and one that the user cannot see or change
export const noItem = (reject: typeof rejectOfServer) =>
    reject('no_such_item', 'This file does not exist.')
export const noFile = (reject: typeof rejectOfServer) => reject('no_file', 'This item has no file.')

const labelOf = (text: string) => [...text].slice(0, LABEL_CHARS).join('')

/**
 * The content that a restore replaces must stay, and the daily job removes only automatic versions with no label. The
 * newest version can have this content already. The server removes the copy that no record holds after a day.
 */
async function keepBeforeRestore(
    tx: Tx,
    item: VersionItem,
    copy: Copy,
    keep: Parameters<typeof addVersion>[3] & { label: string }
) {
    const newest = await newestVersion(tx, item.id)
    if (newest?.source_file !== keep.of) {
        await addVersion(tx, item, copy, keep)
        return
    }
    if (newest.source === 'auto' && !newest.label) {
        await tx.update('drive/versions', newest.id, { label: keep.label })
    }
}

export function versionCalls(server: CallServer) {
    const { db, files, reject } = server
    const noVersion = () => reject('no_such_version', 'This version does not exist.')

    const notCopied: Record<NotCopied, () => Error> = {
        no_item: () => noItem(reject),
        too_large: () =>
            reject(
                'file_too_large_to_keep',
                'This file is too large to keep a version of it. Nothing was changed.'
            ),
        changed: () => reject('write_conflict', 'This file changed at the same time. Try again.'),
    }

    /** Again in the transaction of a write: a copy takes time, and the right can end in it. */
    async function requireRight(read: ReadDb, user: User, item: string) {
        const role = await roleOn(read, user, item)
        if (role === null || !canWrite(role)) throw noItem(reject)
    }

    /** Before each write with full authority: the level in the package, then the right on the item. */
    async function requireWriter(user: User, item: string) {
        await requirePackageWrite({ db, reject }, user, 'drive', () => mayChange(db, user.id, item))
        await requireRight(db, user, item)
    }

    async function storedFile(file: string) {
        try {
            const { file: stored, body } = await files.get(file)
            await body.cancel()
            return stored
        } catch (error) {
            // The write refuses the id with the answer for a file of another person, so the two look the same
            if (error instanceof Error && 'code' in error && error.code === 'not_found') return null
            throw error
        }
    }

    return {
        async replaceFile(user: User, { item, file }: { item: string; file: string }) {
            await requireWriter(user, item)
            const next = await storedFile(file)
            const result = await writeWithCopies(
                server,
                item,
                now => (now.file && now.file !== file ? [now.file] : []),
                async (tx, now, [old]) => {
                    await requireRight(tx, user, item)
                    // A second try after a lost answer
                    if (now.file === file) return
                    if (old && now.file) {
                        const version = { source: 'upload' as const, by: user.id, of: now.file }
                        await addVersion(tx, now, old, version)
                    }
                    // As the caller: the server then takes only a file that this user uploaded and that no record holds
                    await tx.as(user).update('drive/items', item, {
                        file,
                        size: next?.size ?? 0,
                        mime_type: mimeOf(now.name, next?.type ?? ''),
                    })
                }
            )
            if ('refused' in result) throw notCopied[result.refused]()
            return {}
        },

        async snapshot(user: User, { item, label }: { item: string; label?: string }) {
            await requireWriter(user, item)
            const input = { item, label: label?.trim(), source: 'user' as const, by: user.id }
            const result = await keepContent(server, input, tx => requireRight(tx, user, item))
            if ('version' in result) return result
            // A version of a person is never `same_file`
            if (result.skipped === 'no_file' || result.skipped === 'same_file') throw noFile(reject)
            throw notCopied[result.skipped]()
        },

        async restoreVersion(user: User, { item, version }: { item: string; version: string }) {
            await requireWriter(user, item)
            const old = await db.get('drive/versions', version, {
                fields: ['item', 'number', 'file', 'state', 'label'] as const,
            })
            if (old === null || old.item !== item || !old.file) throw noVersion()
            const source = old.file
            const of = old.label || `Version ${old.number}`
            const label = labelOf(`Restored from ${of}`)
            const before = labelOf(`Before the restore of ${of}`)
            const by = user.id

            const result = await writeWithCopies(
                server,
                item,
                // The content of now, then two of the old content: one for the item and one for the new version
                now => [
                    ...(now.file ? [now.file] : []),
                    source,
                    source,
                    ...(old.state ? [old.state] : []),
                ],
                async (tx, now, copies) => {
                    const rest = [...copies]
                    await requireRight(tx, user, item)
                    const current = now.file ? rest.shift() : undefined
                    const [restored, kept, state] = rest
                    // `copies` has one entry for each source
                    if (!restored || !kept) throw noVersion()
                    if (current && now.file) {
                        const keep = { source: 'user' as const, label: before, by, of: now.file }
                        await keepBeforeRestore(tx, now, current, keep)
                    }
                    // With full authority, because a copy has no owner. `requireRight` above is the check
                    await tx.update('drive/items', item, {
                        file: restored.id,
                        size: restored.size,
                        mime_type: mimeOf(now.name, restored.type),
                    })
                    const named = { source: 'user' as const, label, by, state: state?.id }
                    await addVersion(tx, now, kept, { ...named, of: restored.id })
                }
            )
            if ('refused' in result) throw notCopied[result.refused]()
            return {}
        },
    }
}
