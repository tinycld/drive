import { describe, expect, it } from 'vitest'
import { labelOf } from './row-access'

describe('labelOf', () => {
    it('says only the parts that show', () => {
        expect(labelOf('Projects', false, '', undefined, 'Jan 2')).toBe('Projects Jan 2')
    })
})
