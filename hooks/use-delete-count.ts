import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import type { ActionItem } from '../lib/action-item'
import { deleteText } from '../lib/delete-text'
import schema from '../schema'

const COUNT_AT_MOST = 1000

/** What the delete of an item takes: for a folder, the items that went to the trash with it. */
export function useDeleteCount(item: ActionItem) {
    const items = usePackage('drive').collection(schema.items)
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-delete-count', item.id],
        query: q =>
            item.isFolder
                ? q
                      .from({ item: items })
                      .where(({ item: below }) => eq(below.trashed_root, item.id))
                      .orderBy(({ item: below }) => below.id)
                      // One more, to know if there are more
                      .limit(COUNT_AT_MOST + 1)
                      .select(({ item: below }) => ({ id: below.id }))
                : null,
    })
    const count = item.isFolder && isReady ? (data?.length ?? 0) : null
    return deleteText(item, count, COUNT_AT_MOST)
}
