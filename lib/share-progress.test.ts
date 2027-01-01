import { describe, expect, it } from 'vitest'
import { shareProgressText } from './share-progress'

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
