import { and, inArray, isNull } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { itemRows } from './item-query'
import { useSources } from './use-sources'

// The server refuses a filter of more than 256 nodes, and each id is one. So each 100 ids have a query of their own
const PAGE = 100

function usePage(ids: string[]) {
    const sources = useSources()
    return useLiveQuery({
        queryKey: ['drive-stray-rows', ids.join()],
        query: q =>
            ids.length === 0
                ? null
                : itemRows(q, sources).where(({ item }) =>
                      and(inArray(item.id, ids), isNull(item.trashed_at), isNull(item.attached_to))
                  ),
    })
}

const pageOf = (ids: string[], number: number) => ids.slice(number * PAGE, (number + 1) * PAGE)

/** The rows of at most 500 items, which is the most that the server gives for `drive.strayItems`. */
export function useStrayRows(ids: string[]) {
    // A fixed number of hooks. A page with no id has no query
    const pages = [
        usePage(pageOf(ids, 0)),
        usePage(pageOf(ids, 1)),
        usePage(pageOf(ids, 2)),
        usePage(pageOf(ids, 3)),
        usePage(pageOf(ids, 4)),
    ]
    return {
        rows: pages.flatMap(page => page.data ?? []),
        isError: pages.some(page => page.isLoadingError || page.isCrashed),
    }
}
