import { describe, expect, test } from 'vitest'
import { undoMoves } from './tree-undo'

const item = (name: string, parent: string) => ({ id: name, name, parent, isFolder: false })
const items = [item('a', 'one'), item('b', ''), item('c', 'one'), item('d', 'two')]

describe('the undo of a move', () => {
    test('takes each item back to its own old folder, with one progress for all', async () => {
        const calls: [string | null, string[]][] = []
        const progress: number[][] = []
        const back = await undoMoves(
            items,
            async (group, parent) => {
                calls.push([parent, group.map(each => each.id)])
                return { left: [] }
            },
            { onProgress: (done, total) => progress.push([done, total]) }
        )
        expect(calls).toEqual([
            ['one', ['a', 'c']],
            [null, ['b']],
            ['two', ['d']],
        ])
        expect(progress).toEqual([
            [0, 4],
            [2, 4],
            [3, 4],
        ])
        expect(back).toEqual({ lost: [], unknown: [], elsewhere: 0, error: null })
    })

    test('keeps the unknown items apart, and counts those that are somewhere else', async () => {
        const back = await undoMoves(items, async (group, parent) =>
            parent === 'one' ? { left: [], unknown: group } : { left: [], elsewhere: 1 }
        )
        expect(back.unknown.map(each => each.name)).toEqual(['a', 'c'])
        expect(back.lost).toEqual([])
        expect(back.elsewhere).toBe(2)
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

    test('ends all groups at one "Stop"', async () => {
        let isStopped = false
        const back = await undoMoves(
            items,
            async () => {
                isStopped = true
                return { left: [] }
            },
            { shouldStop: () => isStopped }
        )
        expect(back.lost.map(each => each.name)).toEqual(['b', 'd'])
    })
})
