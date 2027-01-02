import { pageOf } from './page-of'

// The server refuses a filter of more than 256 nodes, and each id is one
const PER_QUERY = 200

// A connection takes 100 live queries, so their number is fixed
export const ACCESS_QUERIES = 5

export const MOST_ACCESS_ITEMS = PER_QUERY * ACCESS_QUERIES

/** The ids of each query of `drive/access` for many items, and if some ids are in no query. */
export function accessChunks(ids: readonly string[]) {
    return {
        chunks: Array.from({ length: ACCESS_QUERIES }, (_, number) =>
            pageOf(ids, number, PER_QUERY)
        ),
        isCut: ids.length > MOST_ACCESS_ITEMS,
    }
}
