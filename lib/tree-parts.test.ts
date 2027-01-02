import { describe, expect, test } from 'vitest'
import { byOldParent, runParts, splitParts } from './tree-parts'

const files = (count: number, from = 0) =>
    Array.from({ length: count }, (_, i) => ({ id: `f${from + i}`, isFolder: false }))
const folders = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `d${i}`, isFolder: true }))
const sizes = (parts: readonly unknown[][]) => parts.map(part => part.length)
const refusal = (reason: string) => Object.assign(new Error(reason), { code: 'rejected', reason })

describe('the parts of a selection', () => {
    test('have at most 75 items, in the order of the selection', () => {
        const items = files(160)
        const parts = splitParts(items)
        expect(sizes(parts)).toEqual([75, 75, 10])
        expect(parts.flat()).toEqual(items)
    })

    test('have at most 25 folders', () => {
        expect(sizes(splitParts(folders(60)))).toEqual([25, 25, 10])
        expect(sizes(splitParts([...folders(25), ...files(50), ...folders(1)]))).toEqual([75, 1])
    })
})

describe('a run of parts', () => {
    const run = (count: number, send: (part: { id: string }[]) => Promise<unknown>) =>
        runParts({ items: files(count), send })

    test('sends them one after the other and tells the progress', async () => {
        const progress: number[][] = []
        const result = await runParts({
            items: files(160),
            send: async () => {},
            onProgress: (done, total) => progress.push([done, total]),
        })
        expect(progress).toEqual([
            [0, 160],
            [75, 160],
            [150, 160],
        ])
        expect(result).toMatchObject({ error: null, left: [] })
        expect(result.moved).toHaveLength(160)
    })

    test('sends a part with too many items again in halves', async () => {
        const sent: number[] = []
        const result = await run(100, async part => {
            if (part.length > 20) throw refusal('too_many_items')
            sent.push(part.length)
        })
        expect(result.error).toBeNull()
        expect(result.moved.map(item => item.id)).toEqual(files(100).map(item => item.id))
        expect(Math.max(...sent)).toBeLessThanOrEqual(20)
    })

    test('stops at a part of one item that is refused', async () => {
        const error = refusal('too_many_items')
        const result = await run(2, async () => Promise.reject(error))
        expect(result).toMatchObject({ error, moved: [] })
        expect(result.left).toHaveLength(2)
    })

    const tooLarge = [
        refusal('too_many_shared_items'),
        Object.assign(new Error('too slow'), { code: 'hook_timeout' }),
    ]

    test.each(tooLarge)('sends a part that is too large for the server in halves', async error => {
        const result = await run(40, async part => {
            if (part.length > 10) throw error
        })
        expect(result).toMatchObject({ error: null, left: [] })
        expect(result.moved).toHaveLength(40)
    })

    test.each(tooLarge)('stops at one item that is too large, which is first left', async error => {
        const result = await run(8, async part => {
            if (part.some(item => item.id === 'f5')) throw error
        })
        expect(result.error).toBe(error)
        expect(result.moved.map(item => item.id)).toEqual(files(5).map(item => item.id))
        expect(result.left[0].id).toBe('f5')
    })

    test('stops at a part that fails, and keeps the parts before it', async () => {
        const error = refusal('no_such_item')
        let calls = 0
        const result = await run(200, async () => {
            calls += 1
            if (calls === 2) throw error
        })
        expect(calls).toBe(2)
        expect(result.error).toBe(error)
        expect(result.moved).toHaveLength(75)
        expect(result.left.map(item => item.id)).toEqual(files(125, 75).map(item => item.id))
    })

    const lost = Object.assign(new Error('no answer'), { code: 'unknown_outcome' })

    test('sends a part with a lost answer one more time', async () => {
        let calls = 0
        const result = await run(100, async () => {
            calls += 1
            if (calls === 1) throw lost
        })
        expect(calls).toBe(3)
        expect(result).toMatchObject({ error: null, left: [], unknown: [] })
        expect(result.moved).toHaveLength(100)
    })

    test('keeps a part with two lost answers as not known, and stops', async () => {
        let calls = 0
        const result = await run(200, async () => {
            calls += 1
            if (calls > 1) throw lost
        })
        expect(calls).toBe(3)
        expect(result.error).toBe(lost)
        expect(result.moved).toHaveLength(75)
        expect(result.unknown.map(item => item.id)).toEqual(files(75, 75).map(item => item.id))
        expect(result.left).toHaveLength(50)
    })

    test('can have parts of another size', async () => {
        expect(sizes(splitParts(files(25), 10))).toEqual([10, 10, 5])
    })

    test('stops before the next part when the person asks', async () => {
        let isStopped = false
        const result = await runParts({
            items: files(200),
            send: async () => {
                isStopped = true
            },
            shouldStop: () => isStopped,
        })
        expect(result).toMatchObject({ error: null })
        expect(result.moved).toHaveLength(75)
        expect(result.left).toHaveLength(125)
    })
})

test('an undo has one group for each old folder', () => {
    const items = [
        { id: 'a', parent: 'one' },
        { id: 'b', parent: '' },
        { id: 'c', parent: 'one' },
        { id: 'd', parent: 'two' },
    ]
    expect(byOldParent(items)).toEqual([
        { parent: 'one', items: [items[0], items[2]] },
        { parent: null, items: [items[1]] },
        { parent: 'two', items: [items[3]] },
    ])
})
