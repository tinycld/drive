import { type ReadDb, type RpcContext, reject } from 'ferrobase:server'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'

/**
 * For a function that makes a file, before it makes it. The create asks the same again (`access-rows.ts`), with the same
 * answer: one for a folder that does not exist and one that the user cannot write.
 */
export async function requireFolder(db: ReadDb, user: RpcContext['user'], folder: string) {
    const role = await roleOn(db, user, folder)
    const row = role && canWrite(role) ? await db.get('drive/items', folder) : null
    if (!row?.is_folder) {
        throw reject('no_such_folder', 'This folder does not exist.', { field: 'parent' })
    }
}
