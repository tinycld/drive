// Files over WebDAV. The Rust package `dav` of the server does the protocol and writes as the user, with a session of the
// kind `server`, so the rules and the hooks of drive hold there too. This file gives it the fields of an item, and the
// checks that it makes before a write.
import { db, files, registries } from 'ferrobase:server'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { RIGHTS_AT_MOST, sharedTooOften } from '@tinycld/drive/shared/limits'
import { countShown } from './tree'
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

const NAME_IN_TRASH =
    'An item with this name is in the trash. Restore it, delete it forever, or use another name.'
const NAME_TAKEN =
    'An item with this name is here already. Delete it first, or use another name. Nothing changed.'
const STORAGE_FULL = 'The storage is full. Nothing changed.'
const TOO_LARGE = 'This file is too large to replace over WebDAV. Nothing changed.'

interface Target {
    /** The item that the write changes, or '' for a new one */
    id: string
    name: string
    parent: string | null
    user: string
}

/**
 * The server gives a new or moved item a free name. A file client would then not find the item at the address that it
 * wrote, so a write to a name that an item has is refused. `dav` does not see an item in the trash, and it moves the item
 * that a MOVE or a COPY replaces to the trash in the same write.
 */
async function nameRefusal({ id, name, parent, user }: Target) {
    // Raw SQL: it only reads, for a check of server code. The same selects as `server/names.ts`, on the same indexes
    const [holder] = parent
        ? await db.sql<{ trashed_at: number | null }>`SELECT trashed_at FROM drive_items
                WHERE parent = ${parent} AND name = ${name} AND id != ${id} LIMIT 1`
        : await db.sql<{ trashed_at: number | null }>`SELECT trashed_at FROM drive_items
                WHERE owner = ${user} AND parent IS NULL AND name = ${name} AND id != ${id} LIMIT 1`
    if (!holder) return null
    return refuse(409, holder.trashed_at === null ? NAME_TAKEN : NAME_IN_TRASH)
}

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

async function beforeWrite({ user, resource, create, set }: Write) {
    // With no full access, the write itself is refused, and no version comes first
    if ((await packageAccessOf(db, { id: user }, 'drive')) !== 'full') return ok
    // With `create`, `resource` is the folder of the new item
    const id = create ? '' : (resource ?? '')
    const target = { id, name: String(set.name), parent: textOf(set.parent), user }
    const old = id
        ? await db.get('drive/items', id, { fields: ['name', 'parent', 'file'] as const })
        : null
    const isReplaced = old?.name === target.name && (old.parent || null) === target.parent
    if (!isReplaced) return (await nameRefusal(target)) ?? ok
    return old.file ? keepOld(id, old.file, user) : ok
}

/** The write refuses such a tree too (`server/tree.ts`), but a file client then gets no text. */
async function beforeDelete(item: string) {
    const shown = await countShown(db, item, RIGHTS_AT_MOST + 1)
    if (shown <= RIGHTS_AT_MOST) return ok
    return refuse(403, sharedTooOften('trash', { moreThan: RIGHTS_AT_MOST }))
}

registries.provide('dav.hooks', async input => {
    if (input.kind !== 'files') return ok
    if (input.event === 'beforeDelete') return beforeDelete(String(input.resource))
    if (input.event !== 'beforeWrite') return ok
    return beforeWrite({
        user: input.user,
        resource: input.resource ?? null,
        create: input.create === true,
        set: input.set ?? {},
    })
})
