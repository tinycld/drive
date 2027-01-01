import type { Connection } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'
import type { Rpc } from '../ferrobase-rpc'
import type { SharedCount, TreeWrite } from '../shared/limits'
import { treeTimeoutText } from './tree-write-timeout'

interface TreeWriteArgs {
    connection: Connection<Rpc>
    write: TreeWrite
    items: readonly string[]
    /** The folder that a move goes to, or null for the root */
    parent?: string | null
    save: () => Promise<unknown>
}

const TOO_MANY = 'The server did not finish in time. Nothing changed. Take fewer items.'

async function countOf(args: TreeWriteArgs, item: string): Promise<SharedCount> {
    const { connection, write, parent } = args
    try {
        return (await connection.call('drive.countShared', { item, write, parent })).count
    } catch {
        // The text then says "very many times". The error of the write is the one that the user gets
        return null
    }
}

/**
 * Runs a move or a move to the trash, which take all below a folder with them. Each such write of the app goes through
 * here. Several items are one write: all or none. A write of a large shared tree can end with no answer in time, and
 * then gets the text of the bound.
 */
export async function writeTree(args: TreeWriteArgs) {
    try {
        await args.save()
    } catch (error) {
        const timedOut = treeTimeoutText(error, args.write, null)
        if (timedOut === null) throw error
        const [item, ...more] = args.items
        if (item === undefined || more.length > 0) throw new UserError(TOO_MANY)
        const count = await countOf(args, item)
        throw new UserError(treeTimeoutText(error, args.write, count) ?? timedOut)
    }
}
