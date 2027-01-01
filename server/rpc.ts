// The functions that a client calls for the documents and the versions of files
import { files, log, type ReadDb, type RpcContext, reject, rpc } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { canWrite } from '@tinycld/drive/shared/roles'
import { z } from 'zod'
import { roleOn } from './access'
import { documentKindOf } from './document-kinds'
import { addVersion, keepContent, type NotCopied, writeWithCopies } from './versions'

const LABEL_CHARS = 500

const id = z.string().min(1)
const replaceArgs = z.object({ item: id, file: id })
const snapshotArgs = z.object({ item: id, label: z.string().max(LABEL_CHARS).optional() })
const restoreArgs = z.object({ item: id, version: id })
const itemArgs = z.object({ item: id })

// A stored file takes a name of at most 255 bytes, with no control character
const name = z
    .string()
    .trim()
    .min(1)
    .refine(text => new Blob([text]).size <= 255 && !/\p{Cc}/u.test(text))
const newArgs = z.object({ type: z.string().min(1), name, parent: id.optional() })

function parsed<T>(schema: z.ZodType<T>, args: unknown): T {
    const result = schema.safeParse(args)
    if (!result.success) throw reject('bad_arguments', 'This action is not possible.')
    return result.data
}

// One answer for an item that does not exist and one that the user cannot see or change
const noItem = () => reject('no_such_item', 'This file does not exist.')
const noFile = () => reject('no_file', 'This item has no file.')

const NOT_COPIED: Record<NotCopied, () => Error> = {
    no_item: noItem,
    too_large: () =>
        reject(
            'file_too_large_to_keep',
            'This file is too large to keep a version of it. Nothing was changed.'
        ),
    changed: () => reject('write_conflict', 'This file changed at the same time. Try again.'),
}

/** Before each write with full authority: the level in the package, then the right on the item. */
async function requireWriter(ctx: RpcContext, item: string) {
    await requirePackageWrite({ db: ctx.admin.db, reject }, ctx.user, 'drive')
    await requireRight(ctx.admin.db, ctx, item)
}

/** Again in the transaction of a write: a copy takes time, and the right can end in it. */
async function requireRight(db: ReadDb, ctx: RpcContext, item: string) {
    const role = await roleOn(db, ctx.user, item)
    if (role === null || !canWrite(role)) throw noItem()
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

async function blankOf(type: string, name: string) {
    const kind = documentKindOf(type)
    if (!kind?.blank) throw reject('no_document_kind', 'This type of document cannot be made.')
    try {
        return { kind, bytes: await kind.blank(name) }
    } catch (error) {
        log.warn('drive.documents', 'kind_failed', { step: 'blank', type, error: String(error) })
        throw reject('document_not_made', 'The new document could not be made.')
    }
}

export const newDocument = rpc.define(
    'drive.newDocument',
    async (args: { type: string; name: string; parent?: string }, ctx) => {
        const { type, name, parent } = parsed(newArgs, args)
        await requirePackageWrite({ db: ctx.admin.db, reject }, ctx.user, 'drive')
        const { kind, bytes } = await blankOf(type, name)
        const stored = await files.put(bytes, { name, type })
        // The server takes the type from the bytes. A version of the document must find the same kind
        if (documentKindOf(stored.type) !== kind) {
            throw new Error(`the blank of the kind of ${type} is read as ${stored.type}`)
        }
        return ctx.admin.db.transaction(async tx => {
            // As the caller: the rules, and the check of the right to write the folder, are those of an upload
            const { id } = await tx.as(ctx.user).create('drive/items', {
                name,
                is_folder: false,
                owner: ctx.user.id,
                parent: parent ?? null,
            })
            // With full authority, because the file has no owner
            await tx.update('drive/items', id, {
                file: stored.id,
                size: stored.size,
                mime_type: stored.type,
            })
            return { item: id }
        })
    }
)

export const replaceFile = rpc.define(
    'drive.replaceFile',
    async (args: { item: string; file: string }, ctx) => {
        const { item, file } = parsed(replaceArgs, args)
        await requireWriter(ctx, item)
        const next = await storedFile(file)
        const result = await writeWithCopies(
            { db: ctx.admin.db, files },
            item,
            now => (now.file && now.file !== file ? [now.file] : []),
            async (tx, now, [old]) => {
                // A second try after a lost answer
                if (now.file === file) return
                if (old && now.file) {
                    const version = { source: 'upload' as const, by: ctx.user.id, of: now.file }
                    await addVersion(tx, now, old, version)
                }
                // As the caller: the server then takes only a file that this user uploaded and that no record holds
                await tx.as(ctx.user).update('drive/items', item, {
                    file,
                    size: next?.size ?? 0,
                    mime_type: next?.type ?? '',
                })
            }
        )
        if ('refused' in result) throw NOT_COPIED[result.refused]()
        return {}
    }
)

export const snapshot = rpc.define(
    'drive.snapshot',
    async (args: { item: string; label?: string }, ctx) => {
        const { item, label } = parsed(snapshotArgs, args)
        await requireWriter(ctx, item)
        const input = { item, label: label?.trim(), source: 'user' as const, by: ctx.user.id }
        const result = await keepContent({ db: ctx.admin.db, files }, input, tx =>
            requireRight(tx, ctx, item)
        )
        if ('version' in result) return result
        // A version of a person is never `same_file`
        if (result.skipped === 'no_file' || result.skipped === 'same_file') throw noFile()
        throw NOT_COPIED[result.skipped]()
    }
)

const noVersion = () => reject('no_such_version', 'This version does not exist.')

export const restoreVersion = rpc.define(
    'drive.restoreVersion',
    async (args: { item: string; version: string }, ctx) => {
        const { item, version } = parsed(restoreArgs, args)
        await requireWriter(ctx, item)
        const old = await ctx.admin.db.get('drive/versions', version, {
            fields: ['item', 'number', 'file', 'state', 'label'] as const,
        })
        if (old === null || old.item !== item || !old.file) throw noVersion()
        const source = old.file
        const label = [...`Restored from ${old.label || `Version ${old.number}`}`]
            .slice(0, LABEL_CHARS)
            .join('')
        const by = ctx.user.id

        const result = await writeWithCopies(
            { db: ctx.admin.db, files },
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
                await requireRight(tx, ctx, item)
                const current = now.file ? rest.shift() : undefined
                const [restored, kept, state] = rest
                // `copies` has one entry for each source
                if (!restored || !kept) throw noVersion()
                if (current && now.file) {
                    await addVersion(tx, now, current, { source: 'auto', by, of: now.file })
                }
                // With full authority, because a copy has no owner. `requireRight` above is the check
                await tx.update('drive/items', item, {
                    file: restored.id,
                    size: restored.size,
                    mime_type: restored.type,
                })
                const named = { source: 'user' as const, label, by, state: state?.id }
                await addVersion(tx, now, kept, { ...named, of: restored.id })
            }
        )
        if ('refused' in result) throw NOT_COPIED[result.refused]()
        return {}
    }
)

export const currentFile = rpc.define(
    'drive.currentFile',
    async (args: { item: string }, ctx) => {
        const { item } = parsed(itemArgs, args)
        // With the rules of the caller
        const row = await ctx.db.get('drive/items', item, { fields: ['file'] as const })
        if (row === null) throw noItem()
        if (!row.file) throw noFile()
        return { file: row.file }
    },
    { scope: 'read' }
)
