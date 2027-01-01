import { describe, expect, it } from 'vitest'
import { isMenuHold, movableIds } from './dnd'

const items = [
    { id: 'file', parent: 'work' },
    { id: 'work', parent: null },
]

describe('movableIds', () => {
    it('takes the items that are not in the folder', () => {
        expect(movableIds(items, { folder: 'other', above: [] })).toEqual(['file', 'work'])
    })

    it('leaves out an item that is in the folder already', () => {
        expect(movableIds(items, { folder: null, above: [] })).toEqual(['file'])
        expect(movableIds(items, { folder: 'work', above: [] })).toEqual([])
    })

    it('does not put a folder into itself or below itself', () => {
        const folder = [{ id: 'work', parent: null }]
        expect(movableIds(folder, { folder: 'work', above: [] })).toEqual([])
        expect(movableIds(folder, { folder: 'deep', above: ['work', 'middle'] })).toEqual([])
    })
})

describe('isMenuHold', () => {
    it('gives a press that did not move for that long to the menu of the row', () => {
        expect(isMenuHold(1000, 1399)).toBe(false)
        expect(isMenuHold(1000, 1400)).toBe(true)
    })
})
