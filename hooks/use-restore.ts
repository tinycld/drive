import { useFerrobase } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useConnectivityStore } from '@tinycld/core/client/lib/stores/connectivity-store'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { writesAvailability } from '@tinycld/core/client/lib/writes-available'
import type { ActionItem } from '../lib/action-item'
import { runParts } from '../lib/tree-parts'
import { partialText } from '../lib/tree-texts'
import { NEEDS_CONNECTION } from '../lib/tree-write'
import { READ_MS } from '../lib/undo-toast'
import { restoreOps } from '../lib/undo-trash'
import { MOST_ITEMS_IN_A_RESTORE } from '../shared/limits'
import { inTurn, tracked } from '../stores/tree-job-store'
import { useSaveItems } from './use-save-items'
import { queuedInClient } from './use-tree-write'

interface Restore {
    items: readonly ActionItem[]
    /** "Restore to…": the folder that the items go into, or null for My Files */
    parent?: string | null
}

/** "Restore" and "Restore to…". A large selection goes in parts, because each item costs the hook of the write time. */
export function useRestore() {
    const { connection } = useFerrobase()
    const db = useDb()
    const save = useSaveItems()

    const restore = useMutation({
        mutationFn: ({ items, parent }: Restore) => {
            const ids = items.map(item => item.id)
            const run = async (taken: ReadonlySet<string>) => {
                const going = items.filter(item => !taken.has(item.id))
                const goingIds = going.map(item => item.id)
                if (going.length <= MOST_ITEMS_IN_A_RESTORE) {
                    const set = parent === undefined ? {} : { parent }
                    await save(goingIds, { trashed_at: null, ...set })
                    return null
                }
                if (!writesAvailability(useConnectivityStore.getState()).available) {
                    throw new UserError(NEEDS_CONNECTION)
                }
                return tracked(
                    'Restoring',
                    goingIds,
                    () => db?.isClosed ?? true,
                    watch =>
                        runParts({
                            ...watch,
                            items: going,
                            size: MOST_ITEMS_IN_A_RESTORE,
                            send: part => connection.write(restoreOps(part, parent)),
                        })
                )
            }
            return inTurn(ids, run, queuedInClient(ids.length))
        },
        onSuccess: result => {
            if (!result || (result.left.length === 0 && result.unknown.length === 0)) return
            const { moved, left, unknown, error } = result
            const reason = error ? errorToString(error) : null
            useToastStore.getState().addToast({
                title: 'Not all items came back',
                body: partialText(moved.length, left, reason, unknown),
                variant: 'error',
                duration: READ_MS,
            })
        },
    })
    return restore.mutate
}
