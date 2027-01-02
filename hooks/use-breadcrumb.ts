import { usePackage } from '@ferrobase/client/react'
import { inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useState } from 'react'
import { inAny } from '../lib/in-any'
import schema from '../schema'

// The server refuses a filter of more than 256 nodes, and each id of the query is one
const MOST_LEVELS = 200

export interface Crumb {
    id: string
    name: string
    ownerId: string
}

/**
 * The folder and each folder above it, the top first. It reads the parents one level at a time, with one query. A parent
 * that the user cannot read ends the path: a person with a right to a subfolder sees the path from that folder on.
 */
export function useBreadcrumb(folderId: string | null) {
    const items = usePackage('drive').collection(schema.items)
    const [walked, setWalked] = useState<{ folder: string | null; ids: string[] }>({
        folder: null,
        ids: [],
    })
    const start = folderId ? [folderId] : []
    const ids = walked.folder === folderId ? walked.ids : start
    // Its own query: the name of the open folder stays while the path above it loads
    const { record: folder, isLoading } = useRecord(items, folderId)
    const { data, isReady, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-path', ids.join()],
        query: q =>
            ids.length === 0
                ? null
                : q
                      .from({ item: items })
                      .where(({ item }) => inAny(ids, some => inArray(item.id, some))),
    })

    const rows = folder ? [...(data ?? []), folder] : (data ?? [])
    const byId = new Map(rows.map(item => [item.id, item]))
    const crumbs: Crumb[] = []
    let next = folderId
    while (next && crumbs.length < MOST_LEVELS) {
        const item = byId.get(next)
        if (!item) break
        crumbs.unshift({ id: item.id, name: item.name, ownerId: item.owner })
        next = item.parent ?? null
    }
    // The next level, during the render: its id is known only from the row below it
    if (isReady && next && crumbs.length > 0 && !ids.includes(next) && ids.length < MOST_LEVELS) {
        setWalked({ folder: folderId, ids: [...ids, next] })
    }

    const isThere = Boolean(folder?.is_folder) && folder?.trashed_at == null
    return {
        crumbs,
        name: folder?.name,
        /** The folder does not exist, is in the trash, or the user cannot read it. */
        isGone: folderId !== null && !isLoading && !isThere,
        isError: isLoadingError || isCrashed,
    }
}
