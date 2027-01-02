import { describe, expect, test } from 'vitest'
import { MOST_SHARED_IN_A_MOVE, sharedTooOften } from '../shared/limits'
import { treeTimeoutText } from './tree-write-timeout'

const timeout = Object.assign(new Error('the server could not do this write in time'), {
    code: 'hook_timeout',
})

describe('the text of a write of a tree that did not end in time', () => {
    test('is the text of the refusal, with the count', () => {
        for (const write of ['move', 'trash'] as const) {
            expect(treeTimeoutText(timeout, write, 12_345)).toBe(sharedTooOften(write, 12_345))
        }
        expect(treeTimeoutText(timeout, 'move', 12_345)).toContain('12,345')
        expect(treeTimeoutText(timeout, 'move', 12_345)).toContain('Nothing changed.')
    })

    test('says "more than" for a count that stopped at the bound', () => {
        const count = { moreThan: MOST_SHARED_IN_A_MOVE }
        expect(treeTimeoutText(timeout, 'move', count)).toBe(sharedTooOften('move', count))
    })

    test('has no number when the count cannot be had', () => {
        expect(treeTimeoutText(timeout, 'trash', null)).not.toMatch(/\d/)
    })

    test('is for no other write, and for a move or a trash with no shared item', () => {
        expect(treeTimeoutText(timeout, null, 12_345)).toBeNull()
        expect(treeTimeoutText(timeout, 'move', 0)).toBeNull()
        expect(treeTimeoutText(timeout, 'trash', 0)).toBeNull()
    })

    test('is for no other error', () => {
        const refusal = Object.assign(new Error('no'), { code: 'rejected' })
        for (const error of [refusal, new Error('no'), null, 'hook_timeout']) {
            expect(treeTimeoutText(error, 'move', MOST_SHARED_IN_A_MOVE)).toBeNull()
        }
    })
})
