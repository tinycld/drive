import { type FerrobaseCollection, ferrobaseSearch } from '@ferrobase/client'
import { and, isNull } from '@ferrobase/client/schema'
import { BasicIndex, createCollection, useLiveQuery } from '@tanstack/react-db'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { useDebouncedValue } from '@tinycld/core/client/lib/use-debounced-value'
import { useMemo } from 'react'
import schema from '../schema'
import { itemRows, type Sources } from './item-query'
import { useSources } from './use-sources'

const MOST_FOUND = 200
const DEBOUNCE_MS = 250
/** The server gives a connection 8 live searches. Each word that a person types is one, so an old one must end soon. */
const SEARCH_GC_MS = 100

/** One character finds nothing on the server. */
export const isSearch = (typed: string) => typed.trim().length >= 2

/** The items that the server finds by name and description, in each folder that the user can read. */
export function useSearchItems(typed: string) {
    const db = useDb()
    if (db === null) throw new Error('The search needs a DataProvider above it')
    const sources = useSources()
    const debounced = useDebouncedValue(typed, DEBOUNCE_MS)
    const text = isSearch(typed) && isSearch(debounced) ? debounced.trim() : ''

    const found = useMemo(() => {
        if (text === '') return null
        const collection = createCollection({
            ...ferrobaseSearch({
                connection: db.connection,
                package: 'drive',
                collection: schema.items,
                text,
                prefix: true,
                where: row => and(isNull(row.trashed_at), isNull(row.attached_to)),
                orderBy: [
                    { field: 'name', direction: 'asc' },
                    { field: 'id', direction: 'asc' },
                ],
                // One more, to know if there are more than the list shows
                limit: MOST_FOUND + 1,
            }),
            gcTime: SEARCH_GC_MS,
            autoIndex: 'eager',
            defaultIndexType: BasicIndex<string>,
        })
        // It has the rows of the collection, and the list only reads them
        return collection as unknown as FerrobaseCollection<typeof schema.items>
    }, [db, text])

    const { data, isReady, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-search', found?.id ?? ''],
        query: q => (found ? itemRows(q, { ...sources, items: found } satisfies Sources) : null),
    })
    const rows = found ? (data ?? []) : []
    return {
        rows: rows.slice(0, MOST_FOUND),
        isCut: rows.length > MOST_FOUND,
        isLoading: isSearch(typed) && !(found && isReady),
        isError: isLoadingError || isCrashed,
    }
}
