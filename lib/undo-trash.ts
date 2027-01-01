import type { WriteOp } from '@ferrobase/client'

interface Server {
    write: (ops: WriteOp[]) => Promise<void>
    call: (name: 'drive.restore', args: { item: string }) => Promise<unknown>
}

interface Trashed {
    id: string
    name: string
}

/**
 * Takes items back from the trash, and gives the names of those that did not come back. The own items are one write: all
 * or none. It is a write by id, because the list no longer holds the rows. The trash hides an item of another person
 * from the owner of the tree, so only a call for each one takes it back.
 */
export async function undoTrash(
    server: Server,
    { own, tree }: { own: readonly Trashed[]; tree: readonly Trashed[] }
) {
    const lost: string[] = []
    if (own.length > 0) {
        const ops: WriteOp[] = own.map(({ id }) => ({
            op: 'update',
            collection: 'drive/items',
            id,
            set: { trashed_at: null },
        }))
        try {
            await server.write(ops)
        } catch {
            lost.push(...own.map(item => item.name))
        }
    }
    for (const { id, name } of tree) {
        try {
            await server.call('drive.restore', { item: id })
        } catch {
            lost.push(name)
        }
    }
    return lost
}
