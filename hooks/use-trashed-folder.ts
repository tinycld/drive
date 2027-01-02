import { usePackage } from '@ferrobase/client/react'
import { inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { inAny } from '../lib/in-any'
import schema from '../schema'

// One query takes this many ids
const MOST_FOLDERS = 200

/** As `useTrashedFolder`, for the folders of several items: true when one of them cannot take its item back. */
export function useAnyTrashedFolder(folders: readonly (string | null)[]) {
    const items = usePackage('drive').collection(schema.items)
    const ids = [...new Set(folders.filter(folder => folder !== null))]
        .sort()
        .slice(0, MOST_FOLDERS)
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-trashed-folders', ids.join()],
        query: q =>
            ids.length === 0
                ? null
                : q
                      .from({ item: items })
                      .where(({ item }) => inAny(ids, some => inArray(item.id, some))),
    })
    if (ids.length === 0 || !isReady) return false
    const rows = data ?? []
    return (
        rows.length < ids.length ||
        rows.some(row => row.trashed_at != null || row.trashed_root != null)
    )
}

/** The folder is in the trash, or the user cannot read it: an item cannot go back into it. Null is My Files. */
export function useTrashedFolder(folder: string | null) {
    const items = usePackage('drive').collection(schema.items)
    const { record, isLoading } = useRecord(items, folder)
    if (folder === null || isLoading) return false
    return !record || record.trashed_at != null || record.trashed_root != null
}
