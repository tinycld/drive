import type { WriteOp } from '@ferrobase/client'
import { MOST_ITEMS_IN_A_RESTORE } from '../shared/limits'
import { isAnswerLost, type Run, runParts } from './tree-parts'

interface Server {
    write: (ops: WriteOp[]) => Promise<void>
    call: (name: 'drive.restore', args: { item: string }) => Promise<unknown>
}

interface Trashed {
    id: string
    name: string
    isFolder: boolean
}

type Watch = Pick<Run<Trashed>, 'onProgress' | 'shouldStop'>

/** The writes that take items out of the trash, and put them into `parent` when it is given. */
export const restoreOps = (items: readonly { id: string }[], parent?: string | null): WriteOp[] =>
    items.map(({ id }) => ({
        op: 'update',
        collection: 'drive/items',
        id,
        set: { trashed_at: null, ...(parent !== undefined && { parent }) },
    }))

/**
 * Takes items back from the trash, and gives the names of those that did not come back, and of those for which the
 * answer was lost. The own items go in parts, each
 * one write: all of it or none. It is a write by id, because the list no longer holds the rows. The trash hides an item
 * of another person from the owner of the tree, so only a call for each one takes it back.
 */
export async function undoTrash(
    server: Server,
    { own, tree }: { own: readonly Trashed[]; tree: readonly Trashed[] },
    watch: Watch = {}
) {
    const back = await runParts({
        ...watch,
        items: own,
        size: MOST_ITEMS_IN_A_RESTORE,
        send: part => server.write(restoreOps(part)),
    })
    const lost = back.left.map(item => item.name)
    const unknown = back.unknown.map(item => item.name)
    for (const { id, name } of tree) {
        if (watch.shouldStop?.()) {
            lost.push(name)
            continue
        }
        try {
            await server.call('drive.restore', { item: id })
        } catch (error) {
            if (isAnswerLost(error)) unknown.push(name)
            else lost.push(name)
        }
    }
    return { lost, unknown }
}
