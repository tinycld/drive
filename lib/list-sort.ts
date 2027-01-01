export const SORT_FIELDS = ['name', 'owner', 'updated', 'size', 'trashed_at'] as const

export type SortField = (typeof SORT_FIELDS)[number]

export interface Sort {
    field: SortField
    direction: 'asc' | 'desc'
}

export const DEFAULT_SORT: Sort = { field: 'name', direction: 'asc' }

/** The same field again turns the direction. Another field starts ascending. */
export function toggledSort(sort: Sort, field: SortField): Sort {
    if (sort.field !== field) return { field, direction: 'asc' }
    return { field, direction: sort.direction === 'asc' ? 'desc' : 'asc' }
}

/** A preference comes from the server, so it can have any value. */
export function savedSortOf(saved: unknown): Sort {
    if (typeof saved !== 'object' || saved === null) return DEFAULT_SORT
    const { field, direction } = saved as Partial<Sort>
    const known = SORT_FIELDS.find(value => value === field)
    if (!known) return DEFAULT_SORT
    return { field: known, direction: direction === 'desc' ? 'desc' : 'asc' }
}

/** The trash shows the date of the delete and no owner. One saved sort is for all lists. */
export function sortFieldIn(field: SortField, isTrash: boolean): SortField {
    if (!isTrash) return field === 'trashed_at' ? 'updated' : field
    if (field === 'owner') return 'name'
    return field === 'updated' ? 'trashed_at' : field
}

interface Sortable {
    id: string
    name: string
    isFolder: boolean
    size: number
    updated: number | null | undefined
    trashedAt: number | null | undefined
    owner: { name: string } | undefined
}

const VALUES: Record<SortField, (row: Sortable) => string | number | null> = {
    name: row => row.name,
    owner: row => row.owner?.name ?? null,
    updated: row => row.updated ?? null,
    size: row => row.size,
    trashed_at: row => row.trashedAt ?? null,
}

function compare(a: string | number, b: string | number) {
    if (typeof a === 'string') return a.localeCompare(String(b), undefined, { numeric: true })
    return a - Number(b)
}

/** Folders first. A row with no value is last, in each direction. */
export function sortRows<Row extends Sortable>(rows: readonly Row[], sort: Sort): Row[] {
    const read = VALUES[sort.field]
    const turn = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1
        const left = read(a)
        const right = read(b)
        if (left !== right) {
            if (left === null) return 1
            if (right === null) return -1
            const order = compare(left, right)
            if (order !== 0) return order * turn
        }
        return a.id.localeCompare(b.id)
    })
}
