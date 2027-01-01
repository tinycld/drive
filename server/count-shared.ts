// The count for the text of a move or a trash that did not end in time (`shared/limits.ts`). It goes with that text at
// the pin that corrects G199 of Ferrobase. The hook of the write was stopped and could not log, so this function does
import { log, type RpcContext, reject } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import type { TreeWrite } from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { countLost, countShown, placeOf } from './tree'

export interface CountShared {
    item: string
    write: TreeWrite
    /** The folder that a move goes to, or null for the root */
    parent?: string | null
}

// One answer for each write that the user may not do, as for an item that does not exist
const noItem = () => reject('no_such_item', 'This file does not exist.')

/** The number of rows that the write changes, for a person who may do that write. */
export async function countShared(
    db: RpcContext['admin']['db'],
    user: RpcContext['user'],
    { item: itemId, write, parent }: CountShared
) {
    await requirePackageWrite({ db, reject }, user, 'drive')
    const mayWrite = async (id: string) => {
        const role = await roleOn(db, user, id)
        return role !== null && canWrite(role)
    }
    if (!(await mayWrite(itemId))) throw noItem()
    const item = await db.get('drive/items', itemId, { fields: ['owner'] as const })
    if (item === null) throw noItem()

    let count: number
    if (write === 'trash') count = await countShown(db, itemId, -1)
    else {
        // Only the owner of an item takes it to the root
        if (parent ? !(await mayWrite(parent)) : item.owner !== user.id) throw noItem()
        const owner = parent ? (await placeOf(db, parent, {})).owner : null
        count = await countLost(db, itemId, parent ?? '', owner ?? item.owner, -1)
    }
    // No file name: the log is for an admin, who cannot read the files of another user
    if (count > 0) {
        log.warn('drive.trash', 'a write of a tree did not end in time', {
            item: itemId,
            write,
            count,
        })
    }
    return { count }
}
