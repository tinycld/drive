import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { downloadItem } from '../lib/download-item'
import { writeTree } from '../lib/tree-write'
import schema from '../schema'

/** The actions of an item that need no dialog. */
export function useItemActions() {
    const items = usePackage('drive').collection(schema.items)
    const shares = usePackage('drive').collection(schema.shares)
    const connection = useFerrobase().connection as Connection<Rpc>
    const db = useDb()

    const trash = useMutation({
        mutationFn: (item: ActionItem) =>
            writeTree({
                connection,
                write: 'trash',
                item: item.id,
                save: () =>
                    items
                        .update(item.id, draft => {
                            // The server gives its own time
                            draft.trashed_at = Date.now()
                        })
                        .when('settled'),
            }),
    })
    const restore = useMutation({
        mutationFn: (id: string) =>
            items.update(id, draft => {
                draft.trashed_at = null
            }),
    })
    const leave = useMutation({
        mutationFn: (shareId: string) => shares.delete(shareId),
    })
    const deleteForever = useMutation({
        mutationFn: async (item: ActionItem) => {
            await connection.call('drive.deleteForever', { item: item.id })
        },
        onSuccess: (_done, item) => {
            // A job deletes, so the row goes some time later
            useToastStore.getState().addToast({
                title: 'Deleting',
                body: `“${item.name}” goes from the trash soon.`,
                variant: 'info',
                duration: 4000,
            })
        },
    })

    return {
        trash: trash.mutate,
        restore: restore.mutate,
        leave: leave.mutate,
        deleteForever: deleteForever.mutate,
        download: (item: ActionItem) => {
            if (db) void downloadItem(db, item)
        },
    }
}
