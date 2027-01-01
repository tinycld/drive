import { usePackage } from '@ferrobase/client/react'
import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/client/lib/logger'
import { accessChunks } from '../lib/access-chunks'
import { inAny } from '../lib/in-any'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'

function useAccessOf(ids: string[]) {
    const access = usePackage('drive').collection(schema.access)
    return useLiveQuery({
        queryKey: ['drive-items-access', ids.join()],
        query: q =>
            ids.length === 0
                ? null
                : q.from({ grant: access }).where(({ grant }) =>
                      and(
                          inAny(ids, some => inArray(grant.item, some)),
                          eq(grant.can_write, true),
                          eq(grant.hidden, false)
                      )
                  ),
    })
}

/**
 * The right of the user on many items of other people, with a fixed number of queries. A person who does not own an item
 * reads only the own rows of `drive/access` and those of the own groups.
 */
export function useItemsAccess(ids: readonly string[]) {
    const access = usePackage('drive').collection(schema.access)
    // Sorted, so that another order of the same ids keeps the queries
    const { chunks, isCut } = accessChunks([...ids].sort())
    const parts = [
        useAccessOf(chunks[0] ?? []),
        useAccessOf(chunks[1] ?? []),
        useAccessOf(chunks[2] ?? []),
        useAccessOf(chunks[3] ?? []),
        useAccessOf(chunks[4] ?? []),
    ]
    const grants = parts.flatMap(part => part.data ?? [])
    const retry = () => {
        for (const part of parts) {
            reloadCrashed(access, part.collection).catch(error => log.error('drive.access', error))
        }
    }
    return {
        isError: parts.some(part => part.isLoadingError || part.isCrashed),
        retry,
        writable: new Set(grants.map(grant => grant.item)),
        /** Items of other people in a tree of the user. */
        treeOwned: new Set(grants.filter(grant => grant.role === 'owner').map(grant => grant.item)),
        isReady: parts.every((part, number) => (chunks[number]?.length ?? 0) === 0 || part.isReady),
        isCut,
    }
}
