import { DATE_WIDTH, type ListColumns, SIZE_WIDTH } from '../../lib/list-columns'
import type { SortField } from '../../lib/list-sort'

interface Column {
    label: string
    flex?: number
    width?: number
    sortField?: SortField
}

/** The columns of the table, as the rows show them. */
export function columnsOf(
    shown: ListColumns,
    { isTrash, canSortByOwner }: { isTrash: boolean; canSortByOwner: boolean }
): Column[] {
    const columns: Column[] = [{ label: 'Name', flex: 3, sortField: 'name' }]
    if (shown.owner && !isTrash) {
        const sortField = canSortByOwner ? ('owner' as const) : undefined
        columns.push({ label: 'Owner', flex: 1, sortField })
    }
    if (shown.date) {
        columns.push({
            label: isTrash ? 'Date deleted' : 'Date modified',
            width: DATE_WIDTH,
            sortField: isTrash ? 'trashed_at' : 'updated',
        })
    }
    if (shown.size) columns.push({ label: 'File size', width: SIZE_WIDTH, sortField: 'size' })
    return columns
}
