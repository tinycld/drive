import { useUserPreference } from '@tinycld/core/client/lib/use-user-preference'
import {
    DEFAULT_SORT,
    type SortField,
    savedSortOf,
    sortFieldIn,
    toggledSort,
} from '../lib/list-sort'

export type ViewMode = 'list' | 'grid'

/** How the user likes the lists: as a list or a grid, and in which order. */
export function useListView(isTrash: boolean) {
    const [mode, setMode] = useUserPreference<ViewMode>('drive', 'view', 'list')
    const [saved, setSort] = useUserPreference('drive', 'sort', DEFAULT_SORT)
    const sort = savedSortOf(saved)
    const field = sortFieldIn(sort.field, isTrash)
    return {
        mode: mode === 'grid' ? ('grid' as const) : ('list' as const),
        setMode,
        sort: { field, direction: sort.direction },
        toggleSort: (next: SortField) => setSort(toggledSort({ ...sort, field }, next)),
    }
}
