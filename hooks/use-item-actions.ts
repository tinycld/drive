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
    /** The user owns the trees, so the app can take the items back. */
    canUndo: boolean
    /** The name of the owner, for one item of another person. */
    ownerName?: string
}

const namesOf = (items: readonly ActionItem[]) =>
    items.length === 1 ? `“${items[0]?.name}”` : `${items.length} items`

/** The actions of items that need no dialog. */
export function useItemActions() {
    const collection = usePackage('drive').collection(schema.items)
    const shares = usePackage('drive').collection(schema.shares)
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>
    const db = useDb()

    // The trash hides an item of another person from the owner of the tree, so only this call can take it back
    const undoTrash = useMutation({
        mutationFn: async (ids: string[]) => {
            for (const id of ids) await connection.call('drive.restore', { item: id })
        },
    })
    const trash = useMutation({
        mutationFn: ({ items }: TrashOptions & { items: readonly ActionItem[] }) => {
            const ids = items.map(item => item.id)
            return writeTree({
                connection,
                write: 'trash',
                items: ids,
                save: () =>
                    collection
                        .update(ids, drafts => {
                            // The server gives its own time
                            const at = Date.now()
                            for (const draft of drafts) draft.trashed_at = at
                        })
                        .when('settled'),
            })
        },
        onSuccess: (_done, { items, canUndo, ownerName }) => {
            // An own item is in the user's own trash
            const others = items.filter(item => item.ownerId !== userId)
            if (others.length === 0) return
            const title = 'Moved to trash'
            const isOne = others.length === 1
            if (canUndo) {
                const ids = others.map(item => item.id)
                tell().addToast({
                    title,
                    body: `${namesOf(others)} ${isOne ? 'is in the trash of its owner' : 'are in the trash of their owners'}.`,
                    variant: 'info',
                    duration: UNDO_MS,
                    action: { label: 'Undo', onPress: () => undoTrash.mutate(ids) },
                })
                return
            }
            tell().addToast({
                title,
                body: isOne
                    ? `${ownerName || 'Its owner'} can restore it from the trash.`
                    : 'Their owners can restore them from the trash.',
                variant: 'info',
                duration: UNDO_MS,
            })
        },
    })
    const restore = useMutation({
        mutationFn: (ids: string[]) =>
            collection.update(ids, drafts => {
                for (const draft of drafts) draft.trashed_at = null
            }),
    })
    const leave = useMutation({
        mutationFn: (shareIds: string[]) => shares.delete(shareIds),
    })
    const deleteForever = useMutation({
        mutationFn: async (items: readonly ActionItem[]) => {
            for (const item of items) {
                await connection.call('drive.deleteForever', { item: item.id })
            }
        },
        onSuccess: (_done, items) => {
            // A job deletes, so the rows go some time later
            const go = items.length === 1 ? 'goes' : 'go'
            tell().addToast({
                title: 'Deleting',
                body: `${namesOf(items)} ${go} from the trash soon.`,
                variant: 'info',
                duration: 4000,
            })
        },
    })

    return {
        trash: (items: readonly ActionItem[], options: TrashOptions) =>
            trash.mutate({ items, ...options }),
        restore: (ids: string[]) => restore.mutate(ids),
        leave: (shareIds: string[]) => leave.mutate(shareIds),
        deleteForever: (items: readonly ActionItem[]) => deleteForever.mutate(items),
        download: (item: ActionItem) => {
            if (db) void downloadItem(db, item)
        },
        /** One after the other: a browser and the share sheet of a device take one file at a time. */
        downloadAll: async (items: readonly ActionItem[]) => {
            if (!db) return
            for (const item of items) await downloadItem(db, item)
        },
        exportTo: (item: ActionItem, to: ExportFormat) => {
            if (db) void exportItem(db, item, to)
        },
    }
}
