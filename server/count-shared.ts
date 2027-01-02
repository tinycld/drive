// The count for the text of a move or a trash that did not end in time (`shared/limits.ts`). It goes with that text at
// the pin that corrects G199 of Ferrobase. The hook of the write was stopped and could not log, so this function does
import { log, type RpcContext, reject } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import {
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_TRASH,
    type SharedCount,
    type TreeWrite,
} from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { checkWrite } from './access-rows'
import { mayChange } from './guest-share'
import { countLost, countShown, ownerOfRows } from './tree'

export interface CountShared {
    item: string
    write: TreeWrite
    /** The folder that a move goes to, or null for the root */
    parent?: string | null
}

// One answer for an item that does not exist and one that the user cannot write
const noItem = () => reject('no_such_item', 'This file does not exist.')

const FIELDS = [
    'owner',
    'name',
    'is_folder',
    'parent',
    'attached_to',
    'trashed_at',
    'trashed_root',
] as const

/**
 * The number of rows that the write changes, for a person who may do that write. A write that the server refuses gets
 * its refusal here too, and no number. The count stops at the bound.
 */
export async function countShared(
    db: RpcContext['admin']['db'],
    user: RpcContext['user'],
    { item: itemId, write, parent }: CountShared
) {
    await requirePackageWrite({ db, reject }, user, 'drive', () => mayChange(db, user.id, itemId))
    const most = write === 'trash' ? MOST_SHARED_IN_A_TRASH : MOST_SHARED_IN_A_MOVE
    const rows = await db.transaction(async tx => {
        const role = await roleOn(tx, user, itemId)
        const item = await tx.get('drive/items', itemId, { fields: FIELDS })
        if (item === null || role === null || !canWrite(role)) throw noItem()
        const atMost = most + 1
        if (write === 'trash') {
            await checkWrite(tx, user.id, item, undefined)
            return countShown(tx, itemId, atMost)
        }
        const to = parent ?? null
        if (to === (item.parent || null)) return 0
        await checkWrite(tx, user.id, item, to)
        const owners = {
            before: await ownerOfRows(tx, item.parent, item.owner),
            after: await ownerOfRows(tx, to, item.owner),
        }
        return countLost(tx, itemId, to ?? '', owners, atMost)
    })
    const count: SharedCount = rows > most ? { moreThan: most } : rows
    // The server cannot know if a write did not end in time, so the line says only what it knows. No file name: the log
    // is for an admin, who cannot read the files of another user
    if (rows > 0) {
        log.warn('drive.trash', 'the shared rows of a write of a tree were counted', {
            item: itemId,
            write,
            count,
        })
    }
    return { count }
}
