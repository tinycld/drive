import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { moveRefusal } from '../lib/move-refusal'
import { namesOf } from '../lib/trash-texts'
import { partialText, someNames } from '../lib/tree-texts'
import { undoMoves } from '../lib/tree-undo'
import { offerUndo, READ_MS, UNDO_MS } from '../lib/undo-toast'
import schema from '../schema'
import { useTreeWrite } from './use-tree-write'

const tell = useToastStore.getState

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
    const treeWrite = useTreeWrite()

    const isOwn = (items: readonly ActionItem[]) => items.every(item => item.ownerId === userId)

    const runMove = async (verb: string, items: readonly ActionItem[], parent: string | null) => {
        const ids = items.map(item => item.id)
        try {
            return await treeWrite({
                write: 'move',
                verb,
                items,
                parent,
                save: () =>
                    collection
                        .update(ids, drafts => {
                            for (const draft of drafts) draft.parent = parent
                        })
                        .when('settled'),
            })
        } catch (error) {
            throw moveRefusal(error, isOwn(items))
        }
    }

    const undo = useMutation({
        mutationFn: (moved: readonly ActionItem[]) =>
            undoMoves(moved, (items, parent) => runMove('Moving back', items, parent)),
        onSuccess: ({ lost, error }) => {
            if (lost.length === 0) return
            const names = someNames(lost.map(item => item.name))
            const reason = error ? ` ${errorToString(error)}` : ''
            tell().addToast({
                title: 'Not all items moved back',
                body: `Not moved back: ${names}.${reason}`,
                variant: 'error',
                duration: READ_MS,
            })
        },
    })

    const move = useMutation({
        mutationFn: async ({ items, parent }: Place) =>
            items.length === 0 ? null : runMove('Moving', items, parent),
        onSuccess: (result, { items }) => {
            if (!result || (result.moved.length === 0 && result.left.length === 0)) return
            const { moved, left, error } = result
            const reason = error ? errorToString(moveRefusal(error, isOwn(items))) : null
            offerUndo({
                title: left.length === 0 ? 'Moved' : 'Not all items moved',
                body:
                    left.length === 0
                        ? `${namesOf(moved)} moved.`
                        : partialText(moved.length, left, reason),
                variant: left.length === 0 ? 'info' : 'error',
                duration: left.length === 0 ? UNDO_MS : READ_MS,
                undo: moved.length > 0 ? () => undo.mutate(moved) : undefined,
            })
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
