import { describe, expect, it } from 'vitest'
import type { DriveActionFile, DriveItemAction } from '../client/item-actions'
import { actionsFor, resolveOpenAction } from './resolve-open-action'

const file = (mimeType: string): DriveActionFile => ({
    id: 'one',
    name: 'one',
    mimeType,
    size: 1,
    parent: null,
    file: 'stored',
})

const noIcon = (() => null) as unknown as DriveItemAction['icon']

const action = (id: string, more: Partial<DriveItemAction> = {}): DriveItemAction => ({
    id,
    icon: noIcon,
    label: id,
    onPress: () => {},
    ...more,
})

const isSheet = (item: DriveActionFile) => item.mimeType === 'text/csv'

describe('resolveOpenAction', () => {
    const opener = action('calc.open', { isOpener: true, isApplicable: isSheet })

    it('gives the opener of the file', () => {
        expect(resolveOpenAction(file('text/csv'), [opener])).toBe(opener)
    })

    it('gives null for a file with no opener', () => {
        expect(resolveOpenAction(file('image/png'), [opener])).toBeNull()
    })

    it('gives the first opener when two apply', () => {
        const second = action('other.open', { isOpener: true, isApplicable: isSheet })
        expect(resolveOpenAction(file('text/csv'), [opener, second])).toBe(opener)
    })

    it('opens nothing with an opener that has no isApplicable', () => {
        const all = action('all.open', { isOpener: true })
        expect(resolveOpenAction(file('text/csv'), [all])).toBeNull()
    })

    it('skips an action that applies and is no opener', () => {
        const print = action('calc.print', { isApplicable: isSheet })
        expect(resolveOpenAction(file('text/csv'), [print, opener])).toBe(opener)
        expect(resolveOpenAction(file('text/csv'), [print])).toBeNull()
    })
})

describe('actionsFor', () => {
    it('gives each action that applies, and each one with no isApplicable', () => {
        const all = action('all.do')
        const sheet = action('calc.print', { isApplicable: isSheet })
        expect(actionsFor(file('image/png'), [all, sheet])).toEqual([all])
        expect(actionsFor(file('text/csv'), [all, sheet])).toEqual([all, sheet])
    })
})
