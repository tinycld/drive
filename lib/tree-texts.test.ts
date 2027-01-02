import { describe, expect, test } from 'vitest'
import { partialText, progressText } from './tree-texts'

const named = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `f${i}` }))

describe('the texts of a large move', () => {
    test('says how far it is', () => {
        expect(progressText('Moving', 150, 1000)).toBe('Moving 150 of 1,000')
    })

    test('says how many moved, which did not, and why', () => {
        expect(partialText(75, named(2), 'This is in the trash.')).toBe(
            '75 of 77 moved. Not moved: f0, f1. This is in the trash.'
        )
    })

    test('names three of many, and counts the rest', () => {
        expect(partialText(1500, named(500), null)).toBe(
            '1,500 of 2,000 moved. Not moved: f0, f1, f2 and 497 more.'
        )
    })
})
