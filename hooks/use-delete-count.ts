import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import type { ActionItem } from '../lib/action-item'
import { deleteManyText, deleteText } from '../lib/delete-text'
import schema from '../schema'

const COUNT_AT_MOST = 1000

/** The question of a delete for good. For one folder it counts the items that went to the trash with it. */
export function useDeleteCount(items: readonly ActionItem[]) {
    const collection = usePackage('drive').collection(schema.items)
    const one = items.length === 1 ? items[0] : undefined
    const folder = one?.isFolder ? one.id : null
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-delete-count', folder ?? ''],
        query: q =>
            folder
                ? q
                      .from({ item: collection })
                      .where(({ item: below }) => eq(below.trashed_root, folder))
                      .orderBy(({ item: below }) => below.id)
                      // One more, to know if there are more
                      .limit(COUNT_AT_MOST + 1)
                      .select(({ item: below }) => ({ id: below.id }))
                : null,
    })
    if (!one) return deleteManyText(items.length)
    const count = folder && isReady ? (data?.length ?? 0) : null
    return deleteText(one, count, COUNT_AT_MOST)
}
