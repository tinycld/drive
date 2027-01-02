import { describe, expect, test } from 'vitest'
import { undoMoves } from './tree-undo'

const item = (name: string, parent: string) => ({ id: name, name, parent, isFolder: false })
const items = [item('a', 'one'), item('b', ''), item('c', 'one'), item('d', 'two')]

describe('the undo of a move', () => {
    test('takes each item back to its own old folder', async () => {
        const calls: [string | null, string[]][] = []
        const back = await undoMoves(items, async (group, parent) => {
            calls.push([parent, group.map(each => each.id)])
            return { left: [] }
        })
        expect(calls).toEqual([
            ['one', ['a', 'c']],
            [null, ['b']],
            ['two', ['d']],
        ])
        expect(back).toEqual({ lost: [], error: null })
    })

    test('goes on after a folder that fails, and gives what is not back', async () => {
        const error = new Error('This folder is in the trash.')
        const back = await undoMoves(items, async (group, parent) => {
            if (parent === 'one') throw error
            return { left: parent === 'two' ? group : [] }
        })
        expect(back.lost.map(each => each.name)).toEqual(['a', 'c', 'd'])
        expect(back.error).toBe(error)
    })
})
