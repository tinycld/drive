import { describe, expect, it } from 'vitest'
import { type DropTarget, targetKeyAt } from './drop-targets'

const AT = { x: 300, y: 450 }
const ITEMS = [{ id: 'coin', parent: 'native' }]

function target(folder: string, options: Partial<DropTarget> = {}): DropTarget {
    return {
        isRow: true,
        front: 0,
        isSeen: () => true,
        folder: () => ({ folder, above: [] }),
        rect: { left: 200, top: 400, right: 400, bottom: 600 },
        ...options,
    }
}

describe('targetKeyAt', () => {
    // A page stays mounted behind the next one, with its cards at their places
    it('takes no target that the person does not see', () => {
        const targets = new Map([
            ['behind', target('personal', { isSeen: () => false })],
            ['front', target('bulk')],
        ])
        expect(targetKeyAt(AT, ITEMS, targets, null)).toBe('front')
    })

    it('gives null when only an unseen target has the point', () => {
        const targets = new Map([['behind', target('personal', { isSeen: () => false })]])
        expect(targetKeyAt(AT, ITEMS, targets, null)).toBeNull()
    })

    it('takes the one in front of two at one point', () => {
        const targets = new Map([
            ['page', target('bulk')],
            ['drawer', target('personal', { front: 1, isRow: false })],
        ])
        expect(targetKeyAt(AT, ITEMS, targets, null)).toBe('drawer')
    })

    it('does not fall through to a target behind one that refuses the items', () => {
        const targets = new Map([
            ['page', target('bulk')],
            ['drawer', target('coin', { front: 1 })],
        ])
        expect(targetKeyAt(AT, ITEMS, targets, null)).toBeNull()
    })

    it('takes no row outside the list', () => {
        const targets = new Map([['row', target('bulk')]])
        const list = { left: 0, top: 0, right: 400, bottom: 420 }
        expect(targetKeyAt(AT, ITEMS, targets, list)).toBeNull()
    })
})
