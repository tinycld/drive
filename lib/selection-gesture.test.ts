import { describe, expect, it } from 'vitest'
import { clickAction, pressDownAction, rangeOf, toggled } from './selection-gesture'

const none = { meta: false, shift: false }
const meta = { meta: true, shift: false }
const shift = { meta: false, shift: true }

describe('the press-down of a row', () => {
    it('selects the item alone, so the highlight shows at once', () => {
        expect(pressDownAction('a', none, [])).toBe('single')
        expect(pressDownAction('a', none, ['b'])).toBe('single')
        expect(pressDownAction('a', none, ['a'])).toBe('single')
    })

    it('keeps a selection of several items, so a drag can take all of them', () => {
        expect(pressDownAction('a', none, ['a', 'b'])).toBe('none')
    })

    it('leaves a press with a modifier to the click', () => {
        expect(pressDownAction('a', meta, [])).toBe('none')
        expect(pressDownAction('a', shift, [])).toBe('none')
    })
})

describe('the click of a row', () => {
    it('toggles with ⌘ and takes a range with ⇧', () => {
        expect(clickAction('a', meta, [])).toBe('toggle')
        expect(clickAction('a', shift, ['b'])).toBe('range')
    })

    it('narrows a selection of several items to the clicked one', () => {
        expect(clickAction('a', none, ['a', 'b'])).toBe('single')
        expect(clickAction('a', none, ['a'])).toBe('none')
    })
})

describe('toggled', () => {
    it('adds and removes one id', () => {
        expect(toggled(['a'], 'b')).toEqual(['a', 'b'])
        expect(toggled(['a', 'b'], 'a')).toEqual(['b'])
    })
})

describe('rangeOf', () => {
    const order = ['a', 'b', 'c', 'd']

    it('adds each id from the anchor to the clicked one, in both directions', () => {
        expect(rangeOf(order, 'b', 'd', ['b'])).toEqual(['b', 'c', 'd'])
        expect(rangeOf(order, 'c', 'a', ['d'])).toEqual(['d', 'a', 'b', 'c'])
    })

    it('takes the clicked item alone with no anchor in the list', () => {
        expect(rangeOf(order, null, 'c', ['a'])).toEqual(['c'])
        expect(rangeOf(order, 'gone', 'c', ['a'])).toEqual(['c'])
    })
})
