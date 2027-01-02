import { describe, expect, test } from 'vitest'
import { endOfLink, endText, usageText } from './link-texts'

const DAY = 86_400_000

describe('the texts of a link', () => {
    test('the end of a link', () => {
        const now = Date.UTC(2027, 0, 1, 12)
        expect(endText(null, now)).toBe('Never expires')
        expect(endText(now + 7 * DAY, now)).toBe('Expires Jan 8, 2027')
        expect(endText(now - DAY, now)).toBe('Ended Dec 31, 2026')
        expect(endOfLink(7, now)).toBe(now + 7 * DAY)
        expect(endOfLink(0, now)).toBeNull()
    })

    test('the use of a link', () => {
        expect(usageText(0, null)).toBe('0 downloads · Not opened yet')
        expect(usageText(1, Date.now())).toMatch(/^1 download · Last opened /)
    })
})
