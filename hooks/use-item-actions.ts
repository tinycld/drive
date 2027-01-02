import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { downloadItem } from '../lib/download-item'
import { type ExportFormat, exportItem } from '../lib/export-item'
import { trashPlan } from '../lib/trash-plan'
import { namesOf, trashedText } from '../lib/trash-texts'
import { partialText, someNames } from '../lib/tree-texts'
import { offerUndo, READ_MS, UNDO_MS } from '../lib/undo-toast'
import { undoTrash } from '../lib/undo-trash'
import schema from '../schema'
import { useItemDialogStore } from '../stores/item-dialog-store'
import { tracked } from '../stores/tree-job-store'
import { useTreeWrite } from './use-tree-write'

const tell = useToastStore.getState

interface TrashOptions {
    /** The items of other people that are in a tree of the user, who can so take them back. */
    treeOwned: ReadonlySet<string>
    /** The name of the owner, for one item of another person. */
    ownerName?: string
    /** After the items are in the trash. */
    onTrashed?: () => void
}

/** The actions of items. Only the trash can need a dialog. */
export function useItemActions() {
    const openDialog = useItemDialogStore(s => s.open)
    const collection = usePackage('drive').collection(schema.items)
    const shares = usePackage('drive').collection(schema.shares)
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>
    const db = useDb()
    const treeWrite = useTreeWrite()

    const planOf = (items: readonly ActionItem[], treeOwned: ReadonlySet<string>) =>
        trashPlan(items, userId, treeOwned)
    const undo = useMutation({
        mutationFn: (plan: ReturnType<typeof planOf>) =>
            tracked(
                'Restoring',
                () => db?.isClosed ?? true,
                watch =>
                    undoTrash(
                        {
                            write: ops => connection.write(ops),
                            call: (name, args) => connection.call(name, args),
                        },
                        plan,
                        watch.onProgress
                    )
            ),
        onSuccess: lost => {
            if (lost.length === 0) return
            tell().addToast({
                title: 'Not all items came back',
                body: `Still in the trash: ${someNames(lost)}.`,
                variant: 'error',
                duration: READ_MS,
            })
        },
    })
    const trash = useMutation({
        mutationFn: ({ items }: TrashOptions & { items: readonly ActionItem[] }) => {
            const ids = items.map(item => item.id)
            return treeWrite({
                write: 'trash',
                verb: 'Moving to trash',
                items,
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
        onSuccess: ({ moved, left, error }, { treeOwned, ownerName, onTrashed }) => {
            if (moved.length === 0 && left.length === 0) return
            if (moved.length > 0) onTrashed?.()
            const plan = planOf(moved, treeOwned)
            const isBack = plan.own.length > 0 || plan.tree.length > 0
            const isWhole = left.length === 0
            offerUndo({
                title: isWhole ? 'Moved to trash' : 'Not all items moved to the trash',
                body: isWhole
                    ? trashedText(moved, plan, ownerName)
                    : partialText(moved.length, left, error ? errorToString(error) : null),
                variant: isWhole ? 'info' : 'error',
                duration: isWhole ? UNDO_MS : READ_MS,
                undo: isBack ? () => undo.mutate(plan) : undefined,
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

    const trashNow = (items: readonly ActionItem[], options: TrashOptions) =>
        trash.mutate({ items, ...options })

    return {
        planOf,
        trashNow,
        /** Each way to the trash goes through here: it asks first when the person cannot take an item back. */
        trash: (items: readonly ActionItem[], options: TrashOptions) => {
            if (planOf(items, options.treeOwned).lost.length === 0) {
                trashNow(items, options)
                return
            }
            openDialog({
                kind: 'trash',
                items: [...items],
                treeOwned: [...options.treeOwned],
                ownerName: options.ownerName,
            })
        },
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
