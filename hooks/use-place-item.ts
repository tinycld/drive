import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { notePlace, placeOf } from '../lib/item-queue'
import { moveRefusal } from '../lib/move-refusal'
import { namesOf } from '../lib/trash-texts'
import { partialText } from '../lib/tree-texts'
import { offerUndo, READ_MS, UNDO_MS } from '../lib/undo-toast'
import { inTurn } from '../stores/tree-job-store'
import { useRestore } from './use-restore'
import { useSaveItems } from './use-save-items'
import { queuedInClient, useTreeWrite } from './use-tree-write'
import { useUndoMove } from './use-undo-move'

interface Place {
    items: readonly ActionItem[]
    /** The folder that the items go into, or null for My Files */
    parent: string | null
    /** The name of that folder, for the message of a drag: the person sees that the drop went where they meant */
    to?: string
}

/** "moved", and where, when the move says it */
function movedText(moved: readonly ActionItem[], { parent, to }: Place) {
    if (to === undefined) return `${namesOf(moved)} moved.`
    return `${namesOf(moved)} moved to ${parent === null ? to : `“${to}”`}.`
}

const partTitle = (to: string | undefined) =>
    to === undefined ? 'Not all items moved' : `Not all items moved to ${to}`

/** A move, a restore into a folder and a copy: each puts items into a folder. */
export function usePlaceItem() {
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>
    const treeWrite = useTreeWrite()
    const save = useSaveItems()
    const restore = useRestore()
    const undo = useUndoMove()

    const isOwn = (items: readonly ActionItem[]) => items.every(item => item.ownerId === userId)

    const move = useMutation({
        mutationFn: async ({ items, parent }: Place) => {
            if (items.length === 0) return null
            const ids = items.map(item => item.id)
            const run = async (taken: ReadonlySet<string>) => {
                // A run that waited: "Stop" can have taken items back, and the earlier run can have moved them
                const now = items
                    .filter(item => !taken.has(item.id))
                    .map(item => ({ ...item, parent: placeOf(item) }))
                const moving = now.map(item => item.id)
                notePlace(moving, parent)
                const stayed = (some: readonly ActionItem[]) => {
                    for (const item of some) notePlace([item.id], item.parent || null)
                }
                try {
                    const result = await treeWrite({
                        write: 'move',
                        verb: 'Moving',
                        items: now,
                        parent,
                        save: () => save(moving, { parent }),
                    })
                    stayed(result.left)
                    return result
                } catch (error) {
                    stayed(now)
                    throw error
                }
            }
            try {
                return (await inTurn(ids, run, queuedInClient(ids.length))) ?? null
            } catch (error) {
                throw moveRefusal(error, isOwn(items))
            }
        },
        onSuccess: (result, place) => {
            const { items, parent, to } = place
            if (!result) return
            const { moved, left, unknown, error } = result
            if (moved.length + left.length + unknown.length === 0) return
            const reason = error ? errorToString(moveRefusal(error, isOwn(items))) : null
            const isWhole = left.length + unknown.length === 0
            // The undo of an item that did not move changes nothing
            const back = [...moved, ...unknown]
            offerUndo({
                title: isWhole ? 'Moved' : partTitle(to),
                body: isWhole
                    ? movedText(moved, place)
                    : partialText(moved.length, left, reason, unknown),
                variant: isWhole ? 'info' : 'error',
                duration: isWhole ? UNDO_MS : READ_MS,
                undo: back.length > 0 ? () => undo({ items: back, to: parent }) : undefined,
            })
        },
    })
    const copy = useMutation({
        mutationFn: async ({ items, parent }: Place) => {
            for (const { id, name } of items) {
                await connection.call('drive.copyItem', { item: id, name, parent })
            }
        },
    })

    return { move: move.mutate, restore: (place: Place) => restore(place), copy: copy.mutate }
}
