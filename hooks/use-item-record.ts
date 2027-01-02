import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'

/**
 * One item by its id, for a screen of an address. `useRecord` of core tells no failure, and a file that did not load must
 * not look like one that does not exist.
 */
export function useItemRecord(id: string | null) {
    const items = usePackage('drive').collection(schema.items)
    const { data, isLoading, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['drive-item-record', id ?? ''],
        query: q =>
            id
                ? q
                      .from({ item: items })
                      .where(({ item }) => eq(item.id, id))
                      .findOne()
                : null,
    })
    const record = id ? data : undefined
    const isError = Boolean(id) && (isLoadingError || isCrashed)
    const retry = () => {
        reloadCrashed(items, collection).catch(error => log.error('drive.item', error))
    }
    return {
        record,
        isError,
        /** No such file, or one that the person cannot read. */
        isGone: Boolean(id) && !isLoading && !isError && record === undefined,
        retry,
    }
}
