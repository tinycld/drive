import { describe, expect, it } from 'vitest'
import { createClicks } from './double-click'

describe('createClicks', () => {
    it('says that the second click on one item within 300 ms is a double click', () => {
        const isSecond = createClicks()
        expect(isSecond('a', 1000)).toBe(false)
        expect(isSecond('a', 1299)).toBe(true)
    })

    it('starts again after a double click', () => {
        const isSecond = createClicks()
        isSecond('a', 1000)
        isSecond('a', 1100)
        expect(isSecond('a', 1200)).toBe(false)
    })

    it('is no double click on another item or after the time', () => {
        const isSecond = createClicks()
        isSecond('a', 1000)
        expect(isSecond('b', 1100)).toBe(false)
        expect(isSecond('b', 1400)).toBe(false)
    })
})
