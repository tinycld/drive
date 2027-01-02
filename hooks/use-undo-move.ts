// "Undo" of a move. It is a call and not the normal write: the moved rows left the query of their folder, and only the
// server knows which items are still where the move put them

import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import type { ActionItem } from '../lib/action-item'
import { afterEarlier } from '../lib/item-queue'
import { moveRefusal } from '../lib/move-refusal'
import { runParts } from '../lib/tree-parts'
import { someNames } from '../lib/tree-texts'
import { undoMoves } from '../lib/tree-undo'
import { READ_MS } from '../lib/undo-toast'
import { tracked } from '../stores/tree-job-store'

interface Moved {
    items: readonly ActionItem[]
    /** The folder that the move put them into, or null for My Files */
    to: string | null
}

export function useUndoMove() {
    const { connection: given, userId } = useFerrobase()
    const connection = given as Connection<Rpc>
    const db = useDb()

    const undo = useMutation({
        mutationFn: ({ items, to }: Moved) =>
            afterEarlier(
                items.map(item => item.id),
                () =>
                    tracked(
                        'Moving back',
                        () => db?.isClosed ?? true,
                        watch =>
                            undoMoves(
                                items,
                                async (group, parent, before) => {
                                    const run = await runParts({
                                        items: group,
                                        shouldStop: watch.shouldStop,
                                        onProgress: done =>
                                            watch.onProgress(before + done, items.length),
                                        send: part =>
                                            connection.call('drive.moveTree', {
                                                items: part.map(item => item.id),
                                                write: 'move',
                                                parent,
                                                from: to,
                                            }),
                                    })
                                    return {
                                        left: [...run.left, ...run.unknown],
                                        error: run.error,
                                    }
                                },
                                watch
                            )
                    )
            ),
        onSuccess: ({ lost, error }, { items }) => {
            if (lost.length === 0) return
            const isOwn = items.every(item => item.ownerId === userId)
            const names = someNames(lost.map(item => item.name))
            const reason = error ? ` ${errorToString(moveRefusal(error, isOwn))}` : ''
            useToastStore.getState().addToast({
                title: 'Not all items moved back',
                body: `Not moved back: ${names}.${reason}`,
                variant: 'error',
                duration: READ_MS,
            })
        },
    })
    return undo.mutate
}
