import { describe, expect, it } from 'vitest'
import { marqueeSelection, normalizeRect, rectsIntersect, sameSelection } from './marquee'

const rect = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
})

describe('normalizeRect', () => {
    it('is the same for each direction of a drag', () => {
        const box = rect(10, 20, 30, 40)
        expect(normalizeRect({ x: 10, y: 20 }, { x: 30, y: 40 })).toEqual(box)
        expect(normalizeRect({ x: 30, y: 40 }, { x: 10, y: 20 })).toEqual(box)
        expect(normalizeRect({ x: 30, y: 20 }, { x: 10, y: 40 })).toEqual(box)
    })
})

describe('rectsIntersect', () => {
    it('finds an overlap, and not a shared edge', () => {
        expect(rectsIntersect(rect(0, 0, 10, 10), rect(5, 5, 15, 15))).toBe(true)
        expect(rectsIntersect(rect(0, 0, 10, 10), rect(10, 0, 20, 10))).toBe(false)
        expect(rectsIntersect(rect(0, 0, 10, 10), rect(20, 20, 30, 30))).toBe(false)
    })
})

describe('marqueeSelection', () => {
    const rects = [
        { id: 'a', rect: rect(0, 0, 10, 10) },
        { id: 'b', rect: rect(0, 20, 10, 30) },
    ]
    const over = (marquee: ReturnType<typeof rect>, additive: boolean, base: string[]) =>
        marqueeSelection({ itemRects: rects, marquee, additive, base })

    it('is the items under the box', () => {
        expect(over(rect(0, 0, 10, 25), false, ['c'])).toEqual(['a', 'b'])
        expect(over(rect(0, 0, 10, 5), false, ['c'])).toEqual(['a'])
    })

    it('adds to the selection of before with ⌘, and never takes one of it away', () => {
        expect(over(rect(0, 20, 10, 25), true, ['c'])).toEqual(['c', 'b'])
        expect(over(rect(100, 100, 110, 110), true, ['c'])).toEqual(['c'])
    })
})

describe('sameSelection', () => {
    it('compares the ids, not the order', () => {
        expect(sameSelection(['a', 'b'], ['b', 'a'])).toBe(true)
        expect(sameSelection(['a'], ['a', 'b'])).toBe(false)
        expect(sameSelection(['a', 'c'], ['a', 'b'])).toBe(false)
    })
})
