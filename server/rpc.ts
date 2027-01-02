// The functions that a client calls for the documents, the versions of files and the trash
import { files, log, type ReadDb, type RpcContext, reject, rpc } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { canWrite, SHARE_ROLES, type ShareRole } from '@tinycld/drive/shared/roles'
import { z } from 'zod'
import { roleOn } from './access'
import { type CountShared, countShared } from './count-shared'
import { documentKindOf } from './document-kinds'
import { mayChange } from './guest-share'
import { inviteTo } from './invite'
import { changeLink, type LinkChange, makeLink } from './share/manage'
import { restoreItem, startDelete } from './trash'
import { type TreeArgs, writeTree } from './tree-write'
import { LABEL_CHARS, noFile, noItem, versionCalls } from './version-calls'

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

/**
 * Before the kind makes a file. The create asks the same again (`access-rows.ts`), with the same answer: one for a folder
 * that does not exist and one that the user cannot write.
 */
async function requireFolder(db: ReadDb, user: RpcContext['user'], folder: string) {
    const role = await roleOn(db, user, folder)
    const row = role && canWrite(role) ? await db.get('drive/items', folder) : null
    if (!row?.is_folder) {
        throw reject('no_such_folder', 'This folder does not exist.', { field: 'parent' })
    }
}

export const newDocument = rpc.define(
    'drive.newDocument',
    async (args: { type: string; name: string; parent?: string }, ctx) => {
        const { type, name, parent } = parsed(newArgs, args)
        // A guest makes a document in a folder with an editor share, and never in the root
        await requirePackageWrite({ db: ctx.admin.db, reject }, ctx.user, 'drive', () =>
            mayChange(ctx.admin.db, ctx.user.id, parent)
        )
        if (parent) await requireFolder(ctx.admin.db, ctx.user, parent)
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

/** With full authority: each function of `version-calls.ts` checks the right of the caller first. */
const callsOf = ({ admin }: RpcContext) => versionCalls({ db: admin.db, files, reject })

export const replaceFile = rpc.define(
    'drive.replaceFile',
    async (args: { item: string; file: string }, ctx) =>
        callsOf(ctx).replaceFile(ctx.user, parsed(replaceArgs, args))
)

export const snapshot = rpc.define(
    'drive.snapshot',
    async (args: { item: string; label?: string }, ctx) =>
        callsOf(ctx).snapshot(ctx.user, parsed(snapshotArgs, args))
)

export const restoreVersion = rpc.define(
    'drive.restoreVersion',
    async (args: { item: string; version: string }, ctx) =>
        callsOf(ctx).restoreVersion(ctx.user, parsed(restoreArgs, args))
)

export const currentFile = rpc.define(
    'drive.currentFile',
    async (args: { item: string }, ctx) => {
        const { item } = parsed(itemArgs, args)
        // With the rules of the caller
        const row = await ctx.db.get('drive/items', item, { fields: ['file'] as const })
        if (row === null) throw noItem(reject)
        if (!row.file) throw noFile(reject)
        return { file: row.file }
    },
    { scope: 'read' }
)

/** The restore by the owner of the tree, whom the trash hides from the item. The owner of the item writes the item. */
export const restore = rpc.define('drive.restore', async (args: { item: string }, ctx) =>
    restoreItem(ctx.admin.db, ctx.user, parsed(itemArgs, args).item)
)

const inviteArgs = z.object({
    item: id,
    emails: z.array(z.email()).min(1).max(50),
    role: z.enum(SHARE_ROLES),
    message: z.string().trim().max(1000).default(''),
})

export const invite = rpc.define(
    'drive.invite',
    async (args: { item: string; emails: string[]; role: ShareRole; message?: string }, ctx) =>
        inviteTo(ctx, parsed(inviteArgs, args))
)

// A time in milliseconds. Not `.int()`, which refuses a large number before `share/manage.ts` can say why
const end = z.number().positive().refine(Number.isInteger).nullable()
const makeLinkArgs = z.object({ item: id, role: z.enum(SHARE_ROLES), expiresAt: end.optional() })
const changeLinkArgs = z.object({
    link: id,
    role: z.enum(SHARE_ROLES).optional(),
    expiresAt: end.optional(),
    isActive: z.boolean().optional(),
})

export const makeShareLink = rpc.define(
    'drive.makeLink',
    async (args: { item: string; role: ShareRole; expiresAt?: number | null }, ctx) =>
        makeLink(ctx, parsed(makeLinkArgs, args))
)

export const changeShareLink = rpc.define('drive.changeLink', async (args: LinkChange, ctx) =>
    changeLink(ctx, parsed(changeLinkArgs, args))
)

const countArgs = z.object({
    item: id,
    write: z.enum(['move', 'trash']),
    parent: id.nullable().optional(),
})

export const countSharedRows = rpc.define(
    'drive.countShared',
    async (args: CountShared, ctx) => countShared(ctx.admin.db, ctx.user, parsed(countArgs, args)),
    { scope: 'read' }
)

const treeArgs = z.object({
    // No `max`: the bound of `tree-write.ts` gives the text of the refusal, and the server bounds the size of a call
    // (`writes.maxChangeBytes`)
    items: z.array(id).min(1),
    write: z.enum(['move', 'trash']),
    parent: id.nullable().optional(),
})

export const moveTree = rpc.define('drive.moveTree', async (args: TreeArgs, ctx) =>
    writeTree(ctx.admin.db, ctx.user, parsed(treeArgs, args))
)

export const deleteForever = rpc.define(
    'drive.deleteForever',
    async (args: { item: string }, ctx) =>
        startDelete(ctx.admin.db, ctx.user, ctx.session, parsed(itemArgs, args).item)
)
