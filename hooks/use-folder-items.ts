import { and, eq, isNull, not } from '@tanstack/db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { COPY_MARK } from '@tinycld/drive/shared/copy-mark'
import type { Section } from '../lib/drive-hrefs'
import type { Sort, SortField } from '../lib/list-sort'
import { mergeStrays } from '../lib/merge-strays'
import { itemRows } from './item-query'
import { useSources } from './use-sources'
import { useStrayIds } from './use-stray-items'
import { useStrayRows } from './use-stray-rows'

/** The most items that a folder shows. The server refuses a query with more than 10,000 rows of one first value. */
export const MOST_ITEMS = 9500
const MOST_RECENT = 20

// The owner has no order on the server: the id of a user says nothing about the name
const COLUMNS = {
    name: 'name',
    owner: 'name',
    updated: 'updated',
    size: 'size',
    trashed_at: 'trashed_at',
} as const satisfies Record<SortField, string>

export interface ItemsView {
    section: Section
    /** Null at the top of My Files. */
    folder: string | null
    sort: Sort
}

/** The items of a folder, of My Files, of Recent or of the trash. The other sections read their shares and stars. */
export function useFolderItems({ section, folder, sort }: ItemsView) {
    const sources = useSources()
    const isEnabled = section === 'files' || section === 'recent' || section === 'trash'
    const column = COLUMNS[sort.field]
    // The own items in folders that the user cannot read show at the top of My Files too
    const strays = useStrayIds(section === 'files' && folder === null)
    const strayed = useStrayRows(strays.ids)
    const { data, isLoading, isLoadingError, isCrashed } = useMyLiveQuery(
        (q, { userId }) => {
            if (!isEnabled) return null
            const all = itemRows(q, sources)
            if (section === 'recent') {
                return all
                    .where(({ item }) =>
                        and(
                            eq(item.is_folder, false),
                            isNull(item.trashed_at),
                            isNull(item.attached_to)
                        )
                    )
                    .orderBy(({ item }) => item.updated, { direction: 'desc', nulls: 'last' })
                    .orderBy(({ item }) => item.id)
                    .limit(MOST_RECENT)
            }
            const listed =
                section === 'trash'
                    ? all.where(({ item }) =>
                          and(
                              eq(item.owner, userId),
                              not(isNull(item.trashed_at)),
                              not(eq(item.trashed_at, COPY_MARK)),
                              isNull(item.trashed_root)
                          )
                      )
                    : all.where(({ item }) =>
                          and(
                              folder === null
                                  ? and(isNull(item.parent), eq(item.owner, userId))
                                  : eq(item.parent, folder),
                              isNull(item.trashed_at),
                              isNull(item.attached_to)
                          )
                      )
            return (
                listed
                    .orderBy(({ item }) => item[column], {
                        direction: sort.direction,
                        nulls: 'last',
                    })
                    .orderBy(({ item }) => item.id)
                    // One more, to know if there are more than the list shows
                    .limit(MOST_ITEMS + 1)
            )
        },
        { queryKey: ['drive-items', section, folder ?? '', column, sort.direction] }
    )
    const rows = data ?? []
    return {
        rows: mergeStrays(rows.slice(0, MOST_ITEMS), strayed.rows),
        isCut: rows.length > MOST_ITEMS,
        isStraysCut: strays.isCut,
        isStraysError: strays.isError || strayed.isError,
        isLoading: isEnabled && isLoading,
        isError: isLoadingError || isCrashed,
    }
}

type Row = ReturnType<typeof useFolderItems>['rows'][number]

/** A row of a list. Without the marks of the live query (`$…`), which a row of a related list does not have. */
export type DriveItem = Omit<Row, `$${string}`>
