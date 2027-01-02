// A copy of a file: a new item of the caller, with a stored file of its own and no share
import { files, type RpcContext, reject } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { type RoomDb, storageRoom } from '@tinycld/core/server/quota/storage-room'
import type { MadeItem } from '@tinycld/drive/shared/made-item'
import { safeName } from '@tinycld/drive/shared/name'
import { roleOn } from './access'
import { COPY_BYTES_AT_MOST, copyStoredFile } from './copy-file'
import { requireFolder } from './require-folder'

export interface CopyItem {
    item: string
    name: string
    /** The folder of the copy, or null for the root of the caller */
    parent: string | null
}

const FIELDS = ['is_folder', 'file', 'mime_type'] as const

// One answer for an item that does not exist and one that the caller cannot read
async function sourceOf({ admin, user }: RpcContext, id: string) {
    const role = await roleOn(admin.db, user, id)
    const row = role === null ? null : await admin.db.get('drive/items', id, { fields: FIELDS })
    if (row === null) throw reject('no_such_item', 'This file does not exist.')
    if (row.is_folder || !row.file) throw reject('not_a_file', 'Only a file can be copied.')
    return { file: row.file, type: row.mime_type }
}

async function sizeToCopy(file: string) {
    const stored = await files.get(file)
    await stored.body.cancel()
    const { size } = stored.file
    if (size > COPY_BYTES_AT_MOST) {
        throw reject('file_too_large', 'This file is larger than 1 GB, so it cannot be copied.')
    }
    return size
}

/** Before the bytes are copied. The write of the item checks the limits again. */
async function requireRoom({ admin, user }: RpcContext, bytes: number) {
    const db = admin.db as unknown as RoomDb
    const room = await storageRoom(db, { package: 'drive', user: user.id, bytes })
    if (!room.hasRoom) throw reject(room.code, room.message)
}

export async function copyItemOf(ctx: RpcContext, { item, name, parent }: CopyItem) {
    const { admin, user } = ctx
    await requirePackageWrite({ db: admin.db, reject }, user, 'drive')
    const source = await sourceOf(ctx, item)
    if (parent) await requireFolder(admin.db, user, parent)
    await requireRoom(ctx, await sizeToCopy(source.file))
    const stored = await copyStoredFile(files, source.file)
    return admin.db.transaction(async tx => {
        // As the caller: the rules, the free name and the check of the folder are those of an upload
        const made = await tx.as(user).create('drive/items', {
            name: safeName(name),
            is_folder: false,
            owner: user.id,
            parent,
        })
        // With full authority, because the file has no owner
        await tx.update('drive/items', made.id, {
            file: stored.id,
            size: stored.size,
            mime_type: source.type,
        })
        const answer: MadeItem = {
            item: made.id,
            name: made.name,
            mimeType: source.type ?? '',
            size: stored.size,
            file: stored.id,
        }
        return answer
    })
}
