import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { moveRefusal } from '../lib/move-refusal'
import { writeTree } from '../lib/tree-write'
import schema from '../schema'

interface Place {
    items: readonly ActionItem[]
    /** The folder that the items go into, or null for My Files */
    parent: string | null
}

/** A move, a restore into a folder and a copy: each puts items into a folder. */
export function usePlaceItem() {
    const collection = usePackage('drive').collection(schema.items)
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>

    // One write for all items: all move, or none
    const move = useMutation({
        mutationFn: async ({ items, parent }: Place) => {
            const ids = items.map(item => item.id)
            if (ids.length === 0) return
            try {
                await writeTree({
                    connection,
                    write: 'move',
                    items: ids,
                    parent,
                    save: () =>
                        collection
                            .update(ids, drafts => {
                                for (const draft of drafts) draft.parent = parent
                            })
                            .when('settled'),
                })
            } catch (error) {
                throw moveRefusal(
                    error,
                    items.every(item => item.ownerId === userId)
                )
            }
        },
    })
    const restore = useMutation({
        mutationFn: ({ items, parent }: Place) =>
            collection.update(
                items.map(item => item.id),
                drafts => {
                    for (const draft of drafts) {
                        draft.trashed_at = null
                        draft.parent = parent
                    }
                }
            ),
    })
    const copy = useMutation({
        mutationFn: async ({ items, parent }: Place) => {
            for (const { id, name } of items) {
                await connection.call('drive.copyItem', { item: id, name, parent })
            }
        },
    })

    return { move: move.mutate, restore: restore.mutate, copy: copy.mutate }
}
