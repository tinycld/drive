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
import { afterEarlier, notePlace } from '../lib/item-queue'
import { moveRefusal } from '../lib/move-refusal'
import { runParts } from '../lib/tree-parts'
import { undoText } from '../lib/tree-texts'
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
        mutationFn: ({ items, to }: Moved) => {
            const ids = items.map(item => item.id)
            return afterEarlier(ids, () =>
                tracked(
                    'Moving back',
                    ids,
                    () => db?.isClosed ?? true,
                    watch =>
                        undoMoves(
                            items,
                            async (group, parent, before) => {
                                // A repeated call writes nothing more, so its count says nothing
                                const asked = new Set<string>()
                                let elsewhere = 0
                                const run = await runParts({
                                    items: group,
                                    shouldStop: watch.shouldStop,
                                    onProgress: done =>
                                        watch.onProgress(before + done, items.length),
                                    send: async part => {
                                        const moving = part.map(item => item.id)
                                        const isRepeat = asked.has(moving.join())
                                        asked.add(moving.join())
                                        const { written } = await connection.call(
                                            'drive.moveTree',
                                            { items: moving, write: 'move', parent, from: to }
                                        )
                                        if (!isRepeat) elsewhere += moving.length - written
                                    },
                                })
                                for (const item of run.moved) notePlace([item.id], parent)
                                const { left, unknown, error } = run
                                return { left, unknown, elsewhere, error }
                            },
                            watch
                        )
                )
            )
        },
        onSuccess: (back, { items }) => {
            if (!back) return
            const { lost, unknown, elsewhere, error } = back
            if (lost.length + unknown.length + elsewhere === 0) return
            const isOwn = items.every(item => item.ownerId === userId)
            const reason = error ? errorToString(moveRefusal(error, isOwn)) : null
            useToastStore.getState().addToast({
                title: 'Not all items moved back',
                body: undoText('Not moved back', back, reason),
                variant: 'error',
                duration: READ_MS,
            })
        },
    })
    return undo.mutate
}
