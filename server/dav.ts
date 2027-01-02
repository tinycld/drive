// Files over WebDAV. The Rust package `dav` of the server does the protocol and writes as the user, with a session of the
// kind `server`, so the rules and the hooks of drive hold there too. This file gives it the fields of an item, and the
// checks that it makes before a write.
import { db, files, registries } from 'ferrobase:server'
import { packageGrantOf } from '@tinycld/core/server/pkgaccess'
import { type RoomDb, storageRoom } from '@tinycld/core/server/quota/storage-room'
import { MOST_SHARED_IN_A_TRASH, sharedTooOften } from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { mayChange } from './guest-share'
import { countShown, placeOf } from './tree'
import { keepVersion, newestHolds } from './versions'

registries.provide('dav.files', {
    name: 'drive',
    // The address that file clients of an earlier version have
    aliases: ['/drive'],
    items: {
        collection: 'drive/items',
        parent: 'parent',
        name: 'name',
        folder: 'is_folder',
        file: 'file',
        owner: 'owner',
        // Not `drive/shares`: these rows also give the items that a person gets through a folder
        members: { collection: 'drive/access', item: 'item', user: 'user' },
        deletedAt: 'trashed_at',
        modified: 'updated',
    },
})

const refuse = (status: 403 | 409 | 507, reason: string) => ({ refuse: { status, reason } })
const ok = { ok: true } as const

const STORAGE_FULL = 'The storage is full. Nothing changed.'
const TOO_LARGE = 'This file is too large to replace over WebDAV. Nothing changed.'

/** A PUT replaces the file in its write, so the content of now becomes a version before it. */
async function keepOld(item: string, file: string, user: string) {
    // A second try of the same PUT
    if (await newestHolds(db, item, file)) return ok
    const result = await keepVersion({ db, files }, { item, source: 'upload', by: user })
    if (!('skipped' in result)) return ok
    if (result.skipped === 'no_room') return refuse(507, STORAGE_FULL)
    if (result.skipped === 'too_large') return refuse(507, TOO_LARGE)
    if (result.skipped === 'changed') return refuse(409, 'This file changed at the same time.')
    return ok
}

const textOf = (value: unknown) => (typeof value === 'string' && value ? value : null)

interface Write {
    user: string
    resource: string | null
    create: boolean
    set: Readonly<Record<string, unknown>>
}

/**
 * A full storage gets a text before the bytes come. A file client gives no size, so this asks for one byte, and the write
 * still refuses a file that is larger than the rest.
 */
async function askRoom(roomDb: RoomDb, owner: string) {
    const room = await storageRoom(roomDb, { package: 'drive', user: owner, bytes: 1 })
    return room.hasRoom ? ok : refuse(507, STORAGE_FULL)
}

/**
 * Whether the user can write `item`: with full access, or a guest with an editor share of it. Then `payer` is the owner
 * of a new item below it. Null when the write itself is refused, and no version comes first.
 */
async function writerOf(user: string, item: string | null) {
    const grant = await packageGrantOf(db, { id: user }, 'drive')
    if (grant === 'full') return { payer: async () => user }
    // Hidden rows too, for the folders of a COPY that runs. A trashed item is not there for a file client
    const isShared =
        grant === 'shared' && item && (await mayChange(db, user, item, { hiddenToo: true }))
    if (!item || !isShared) return null
    const payer = async () => (await placeOf(db, item, { viaDocument: true })).owner ?? user
    return { payer }
}

async function beforeWrite(roomDb: RoomDb, { user, resource, create, set }: Write) {
    const writer = await writerOf(user, resource)
    if (writer === null) return ok
    // With `create`, `resource` is the folder of the new item. A COPY asks for each of its files
    if (create || !resource) return set.is_folder ? ok : askRoom(roomDb, await writer.payer())
    const old = await db.get('drive/items', resource, {
        fields: ['name', 'parent', 'file', 'owner'] as const,
    })
    // A MOVE changes the name or the folder, and keeps the content
    const isReplaced = old?.name === set.name && (old?.parent || null) === textOf(set.parent)
    if (!old || !isReplaced) return ok
    // The owner of the item pays for its file and its versions
    const room = await askRoom(roomDb, old.owner)
    if (room !== ok || !old.file) return room
    return keepOld(resource, old.file, user)
}

/** The write refuses such a tree too (`server/tree.ts`), but a file client then gets no text. */
async function beforeDelete(user: string, item: string) {
    // The count says how often the files are shared. A person who may not delete gets the answer of the write
    if ((await writerOf(user, item)) === null) return ok
    const role = await roleOn(db, { id: user }, item)
    if (role === null || !canWrite(role)) return ok
    const most = MOST_SHARED_IN_A_TRASH
    if ((await countShown(db, item, most + 1)) <= most) return ok
    return refuse(403, sharedTooOften('trash', { moreThan: most }))
}

registries.provide('dav.hooks', async (input, ctx) => {
    if (input.kind !== 'files') return ok
    if (input.event === 'beforeDelete') return beforeDelete(input.user, String(input.resource))
    if (input.event !== 'beforeWrite') return ok
    return beforeWrite(ctx.db, {
        user: input.user,
        resource: input.resource ?? null,
        create: input.create === true,
        set: input.set ?? {},
    })
})
