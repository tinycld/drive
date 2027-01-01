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

interface TrashOptions {
    /** The user owns the tree, so the app can take the item back. */
    canUndo: boolean
    /** The name of the owner of the item. */
    ownerName?: string
}

/** The actions of an item that need no dialog. */
export function useItemActions() {
    const items = usePackage('drive').collection(schema.items)
    const shares = usePackage('drive').collection(schema.shares)
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>
    const db = useDb()

    // The trash hides an item of another person from the owner of the tree, so only this call can take it back
    const undoTrash = useMutation({
        mutationFn: async (id: string) => {
            await connection.call('drive.restore', { item: id })
        },
    })
    const trash = useMutation({
        mutationFn: ({ item }: TrashOptions & { item: ActionItem }) =>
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
        onSuccess: (_done, { item, canUndo, ownerName }) => {
            // An own item is in the user's own trash
            if (item.ownerId === userId) return
            const title = 'Moved to trash'
            if (canUndo) {
                tell().addToast({
                    title,
                    body: `“${item.name}” is in the trash of its owner.`,
                    variant: 'info',
                    duration: UNDO_MS,
                    action: { label: 'Undo', onPress: () => undoTrash.mutate(item.id) },
                })
                return
            }
            tell().addToast({
                title,
                body: `${ownerName || 'Its owner'} can restore it from the trash.`,
                variant: 'info',
                duration: UNDO_MS,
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
        trash: (item: ActionItem, options: TrashOptions) => trash.mutate({ item, ...options }),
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
