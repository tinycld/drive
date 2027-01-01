import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { writeTree } from '../lib/tree-write'
import schema from '../schema'

interface Place {
    item: ActionItem
    /** The folder that the item goes into, or null for My Files */
    parent: string | null
}

/** A move, a restore into a folder and a copy: each puts an item into a folder. */
export function usePlaceItem() {
    const items = usePackage('drive').collection(schema.items)
    const connection = useFerrobase().connection as Connection<Rpc>

    const move = useMutation({
        mutationFn: ({ item, parent }: Place) =>
            writeTree({
                connection,
                write: 'move',
                item: item.id,
                parent,
                save: () =>
                    items
                        .update(item.id, draft => {
                            draft.parent = parent
                        })
                        .when('settled'),
            }),
    })
    const restore = useMutation({
        mutationFn: ({ item, parent }: Place) =>
            items.update(item.id, draft => {
                draft.trashed_at = null
                draft.parent = parent
            }),
    })
    const copy = useMutation({
        mutationFn: async ({ item, parent }: Place) => {
            await connection.call('drive.copyItem', { item: item.id, name: item.name, parent })
        },
    })

    return { move: move.mutate, restore: restore.mutate, copy: copy.mutate }
}
