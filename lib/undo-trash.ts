import type { WriteOp } from '@ferrobase/client'
import { runParts } from './tree-parts'

interface Server {
    write: (ops: WriteOp[]) => Promise<void>
    call: (name: 'drive.restore', args: { item: string }) => Promise<unknown>
}

interface Trashed {
    id: string
    name: string
    isFolder: boolean
}

/**
 * Takes items back from the trash, and gives the names of those that did not come back. The own items go in parts, each
 * one write: all of it or none. It is a write by id, because the list no longer holds the rows. The trash hides an item
 * of another person from the owner of the tree, so only a call for each one takes it back.
 */
export async function undoTrash(
    server: Server,
    { own, tree }: { own: readonly Trashed[]; tree: readonly Trashed[] },
    onProgress?: (done: number, total: number) => void
) {
    const back = await runParts({
        items: own,
        onProgress,
        send: part =>
            server.write(
                part.map(({ id }) => ({
                    op: 'update',
                    collection: 'drive/items',
                    id,
                    set: { trashed_at: null },
                }))
            ),
    })
    const lost = back.left.map(item => item.name)
    for (const { id, name } of tree) {
        try {
            await server.call('drive.restore', { item: id })
        } catch {
            lost.push(name)
        }
    }
    return lost
}
