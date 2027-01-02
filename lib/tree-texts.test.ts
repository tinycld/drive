import { describe, expect, test } from 'vitest'
import { partialText, progressText, undoText } from './tree-texts'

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

    test('says for which items it is not known', () => {
        expect(partialText(75, named(1), null, named(2))).toBe(
            '75 of 78 moved. Not moved: f0. It is not known for: f0, f1.'
        )
        expect(partialText(0, [], 'No answer.', named(1))).toBe(
            '0 of 1 moved. It is not known for: f0. No answer.'
        )
    })

    test('of an "Undo" says what is not back, what is not known, and what is elsewhere', () => {
        const back = { lost: named(1), unknown: named(2), elsewhere: 1 }
        expect(undoText('Not moved back', back, 'No answer.')).toBe(
            'Not moved back: f0. It is not known for: f0, f1. 1 item is somewhere else now and did not move back. No answer.'
        )
        expect(undoText('Not moved back', { lost: [], unknown: [], elsewhere: 2 }, null)).toBe(
            '2 items are somewhere else now and did not move back.'
        )
    })

    test('names three of many, and counts the rest', () => {
        expect(partialText(1500, named(500), null)).toBe(
            '1,500 of 2,000 moved. Not moved: f0, f1, f2 and 497 more.'
        )
    })
})
