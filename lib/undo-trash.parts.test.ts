import { describe, expect, test } from 'vitest'
import { MOST_ITEMS_IN_A_RESTORE } from '../shared/limits'
import { undoTrash } from './undo-trash'

const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `f${i}`, name: `f${i}`, isFolder: false }))
const size = MOST_ITEMS_IN_A_RESTORE

describe('the undo of a large move to the trash', () => {
    test('writes in parts of the size of a restore, and gives the items of a part that failed', async () => {
        const sizes: number[] = []
        const { lost } = await undoTrash(
            {
                write: async ops => {
                    sizes.push(ops.length)
                    if (sizes.length === 2) throw new Error('no')
                },
                call: async () => {},
            },
            { own: items(size * 3), tree: [] }
        )
        // A part that fails stops the rest
        expect(sizes).toEqual([size, size])
        expect(lost).toHaveLength(size * 2)
        expect(lost[0]).toBe(`f${size}`)
    })

    test('ends at "Stop", also before the items of other people', async () => {
        let isStopped = false
        const called: string[] = []
        const { lost } = await undoTrash(
            {
                write: async () => {
                    isStopped = true
                },
                call: async (_name, args) => called.push(args.item),
            },
            { own: items(size * 2), tree: items(2) },
            { shouldStop: () => isStopped }
        )
        expect(called).toEqual([])
        expect(lost).toHaveLength(size + 2)
    })
})
