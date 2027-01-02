import { describe, expect, it } from 'vitest'
import { personRows, shareProgressText } from './share-progress'

describe('personRows', () => {
    it('gives the rows of the persons, each with the text of its spread', () => {
        const rows = personRows([
            { id: 'a', user: 'ann', role: 'editor', spread_at: null },
            { id: 'b', user: 'bob', role: 'viewer', spread_at: 1_700_000_000_000 },
            // A share with a group has no person
            { id: 'c', user: null, role: 'viewer', spread_at: null },
        ])
        expect(rows).toEqual([
            { id: 'a', user: 'ann', role: 'editor', progress: 'Applying…' },
            { id: 'b', user: 'bob', role: 'viewer', progress: null },
        ])
    })
})

describe('shareProgressText', () => {
    it('says that a share with no time of the spread is not yet on the items below', () => {
        expect(shareProgressText(null)).toBe('Applying…')
        expect(shareProgressText(undefined)).toBe('Applying…')
    })

    it('says nothing after the spread', () => {
        expect(shareProgressText(1_700_000_000_000)).toBeNull()
        expect(shareProgressText('2027-01-01 10:00:00.000Z')).toBeNull()
    })
})
