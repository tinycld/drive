import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { useConnectivityStore } from '@tinycld/core/client/lib/stores/connectivity-store'
import { writesAvailability } from '@tinycld/core/client/lib/writes-available'
import type { Rpc } from '../ferrobase-rpc'
import { MOST_IN_A_WRITE, writeTree } from '../lib/tree-write'
import { tracked } from '../stores/tree-job-store'

interface Write<T> {
    write: 'move' | 'trash'
    /** "Moving", for the progress */
    verb: string
    items: readonly T[]
    /** For a move: the folder that the items go into, or null for My Files */
    parent?: string | null
    /** The normal write of all items */
    save: () => Promise<unknown>
}

const isOnline = () => writesAvailability(useConnectivityStore.getState()).available

/**
 * For `afterEarlier`: a run of so many items is one normal write, and offline that write is in the queue of the client.
 */
export const queuedInClient = (count: number) => () => count <= MOST_IN_A_WRITE && !isOnline()

/** A move or a move to the trash, by the rules of `writeTree`, with its progress in the bar. */
export function useTreeWrite() {
    const { connection: given } = useFerrobase()
    const connection = given as Connection<Rpc>
    const db = useDb()

    return <T extends { id: string; isFolder: boolean }>(args: Write<T>) => {
        const { write, verb, items, parent, save } = args
        return tracked(
            verb,
            items.map(item => item.id),
            () => db?.isClosed ?? true,
            watch =>
                writeTree({
                    items,
                    save,
                    isOnline: isOnline(),
                    send: part =>
                        connection.call('drive.moveTree', {
                            items: part.map(item => item.id),
                            write,
                            parent,
                        }),
                    ...watch,
                })
        )
    }
}
