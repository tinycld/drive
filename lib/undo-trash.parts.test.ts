import { describe, expect, test } from 'vitest'
import { undoTrash } from './undo-trash'

const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `f${i}`, name: `f${i}`, isFolder: false }))

describe('the undo of a large move to the trash', () => {
    test('writes in parts, and gives the items of a part that failed', async () => {
        const sizes: number[] = []
        const lost = await undoTrash(
            {
                write: async ops => {
                    sizes.push(ops.length)
                    if (sizes.length === 2) throw new Error('no')
                },
                call: async () => {},
            },
            { own: items(160), tree: [] }
        )
        // A part that fails stops the rest
        expect(sizes).toEqual([75, 75])
        expect(lost).toHaveLength(85)
        expect(lost[0]).toBe('f75')
    })
})
