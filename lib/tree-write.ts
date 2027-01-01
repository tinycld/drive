import type { Connection } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'
import type { Rpc } from '../ferrobase-rpc'
import type { SharedCount, TreeWrite } from '../shared/limits'
import { treeTimeoutText } from './tree-write-timeout'

interface TreeWriteArgs {
    connection: Connection<Rpc>
    write: TreeWrite
    item: string
    /** The folder that a move goes to, or null for the root */
    parent?: string | null
    save: () => Promise<unknown>
}

async function countOf(args: TreeWriteArgs): Promise<SharedCount> {
    const { connection, write, item, parent } = args
    try {
        return (await connection.call('drive.countShared', { item, write, parent })).count
    } catch {
        // The text then says "very many times". The error of the write is the one that the user gets
        return null
    }
}

/**
 * Runs a move or a move to the trash, which take all below a folder with them. Each such write of the app goes through
 * here. A write of a large shared tree can end with no answer in time, and then gets the text of the bound.
 */
export async function writeTree(args: TreeWriteArgs) {
    try {
        await args.save()
    } catch (error) {
        const timedOut = treeTimeoutText(error, args.write, null)
        if (timedOut === null) throw error
        throw new UserError(treeTimeoutText(error, args.write, await countOf(args)) ?? timedOut)
    }
}
