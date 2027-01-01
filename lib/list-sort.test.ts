import { describe, expect, test } from 'vitest'
import { DEFAULT_SORT, savedSortOf, sortFieldIn, sortRows, toggledSort } from './list-sort'

const row = (name: string, extra: Partial<Parameters<typeof sortRows>[0][number]> = {}) => ({
    id: name,
    name,
    isFolder: false,
    size: 0,
    updated: null,
    trashedAt: null,
    owner: undefined,
    ...extra,
})

const names = (rows: { name: string }[]) => rows.map(r => r.name)

describe('sortRows', () => {
    test('puts the folders first in each direction', () => {
        const rows = [row('b'), row('z', { isFolder: true }), row('a')]
        expect(names(sortRows(rows, { field: 'name', direction: 'asc' }))).toEqual(['z', 'a', 'b'])
        expect(names(sortRows(rows, { field: 'name', direction: 'desc' }))).toEqual(['z', 'b', 'a'])
    })

    test('sorts by the name of the owner', () => {
        const rows = [row('a', { owner: { name: 'Zoe' } }), row('b', { owner: { name: 'Adam' } })]
        expect(names(sortRows(rows, { field: 'owner', direction: 'asc' }))).toEqual(['b', 'a'])
    })

    test('puts a row with no date last in each direction', () => {
        const rows = [row('none'), row('old', { updated: 1 }), row('new', { updated: 2 })]
        expect(names(sortRows(rows, { field: 'updated', direction: 'asc' }))).toEqual([
            'old',
            'new',
            'none',
        ])
        expect(names(sortRows(rows, { field: 'updated', direction: 'desc' }))).toEqual([
            'new',
            'old',
            'none',
        ])
    })

    test('orders equal values by the id', () => {
        const rows = [row('b', { size: 5 }), row('a', { size: 5 })]
        expect(names(sortRows(rows, { field: 'size', direction: 'desc' }))).toEqual(['a', 'b'])
    })
})

describe('the saved sort', () => {
    test('turns the direction for the same field, and starts ascending for another', () => {
        const once = toggledSort(DEFAULT_SORT, 'name')
        expect(once).toEqual({ field: 'name', direction: 'desc' })
        expect(toggledSort(once, 'size')).toEqual({ field: 'size', direction: 'asc' })
    })

    test('replaces a saved value that is no sort', () => {
        expect(savedSortOf({ field: 'color', direction: 'up' })).toEqual(DEFAULT_SORT)
        expect(savedSortOf(null)).toEqual(DEFAULT_SORT)
    })

    test('reads the date of the trash in place of the date of a change, and the reverse', () => {
        expect(sortFieldIn('updated', true)).toBe('trashed_at')
        expect(sortFieldIn('trashed_at', false)).toBe('updated')
        expect(sortFieldIn('owner', true)).toBe('name')
    })
})
