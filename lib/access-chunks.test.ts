import { describe, expect, it } from 'vitest'
import { accessChunks, MOST_ACCESS_ITEMS } from './access-chunks'

const idsOf = (count: number) => Array.from({ length: count }, (_, at) => `item-${at}`)

describe('accessChunks', () => {
    it('gives a fixed number of parts, also for no id', () => {
        const { chunks, isCut } = accessChunks([])
        expect(chunks).toEqual([[], [], [], [], []])
        expect(isCut).toBe(false)
    })

    it('puts at most 200 ids in one part, in their order', () => {
        const ids = idsOf(450)
        const { chunks, isCut } = accessChunks(ids)
        expect(chunks.map(chunk => chunk.length)).toEqual([200, 200, 50, 0, 0])
        expect(chunks.flat()).toEqual(ids)
        expect(isCut).toBe(false)
    })

    it('says that ids above the limit are not in a part', () => {
        expect(accessChunks(idsOf(MOST_ACCESS_ITEMS)).isCut).toBe(false)
        const { chunks, isCut } = accessChunks(idsOf(MOST_ACCESS_ITEMS + 1))
        expect(chunks.flat()).toHaveLength(MOST_ACCESS_ITEMS)
        expect(isCut).toBe(true)
    })
})
