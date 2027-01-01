import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { downloadItem } from '../lib/download-item'
import { type ExportFormat, exportItem } from '../lib/export-item'
import { writeTree } from '../lib/tree-write'
import schema from '../schema'

// Long enough to read the message and to reach its action
const UNDO_MS = 10_000

const tell = useToastStore.getState

/** The actions of an item that need no dialog. */
export function useItemActions() {
    const items = usePackage('drive').collection(schema.items)
    const shares = usePackage('drive').collection(schema.shares)
    const connection = useFerrobase().connection as Connection<Rpc>
    const db = useDb()

    // The trash hides an item of another person from the owner of the tree, so only this call can take it back
    const undoTrash = useMutation({
        mutationFn: async (id: string) => {
            await connection.call('drive.restore', { item: id })
        },
    })
    const trash = useMutation({
        mutationFn: ({ item }: { item: ActionItem; canUndo: boolean }) =>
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
        onSuccess: (_done, { item, canUndo }) => {
            if (!canUndo) return
            tell().addToast({
                title: 'Moved to trash',
                body: `“${item.name}” is in the trash of its owner.`,
                variant: 'info',
                duration: UNDO_MS,
                action: { label: 'Undo', onPress: () => undoTrash.mutate(item.id) },
            })
        },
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
            tell().addToast({
                title: 'Deleting',
                body: `“${item.name}” goes from the trash soon.`,
                variant: 'info',
                duration: 4000,
            })
        },
    })

    return {
        trash: (item: ActionItem, canUndo: boolean) => trash.mutate({ item, canUndo }),
        restore: restore.mutate,
        leave: leave.mutate,
        deleteForever: deleteForever.mutate,
        download: (item: ActionItem) => {
            if (db) void downloadItem(db, item)
        },
        exportTo: (item: ActionItem, to: ExportFormat) => {
            if (db) void exportItem(db, item, to)
        },
    }
}
