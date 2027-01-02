import { describe, expect, it, vi } from 'vitest'
import { actionsA11y, labelOf } from './row-access'

describe('actionsA11y', () => {
    const actions = [
        { name: 'star', label: 'Star a.txt', onPress: vi.fn() },
        { name: 'more', label: 'More actions', onPress: vi.fn() },
    ]

    it('gives a screen reader each action by its name and its text', () => {
        expect(actionsA11y(actions).accessibilityActions).toEqual([
            { name: 'star', label: 'Star a.txt' },
            { name: 'more', label: 'More actions' },
        ])
    })

    it('runs the action that the screen reader chose, and no other', () => {
        actionsA11y(actions).onAccessibilityAction({ nativeEvent: { actionName: 'more' } })
        expect(actions[1].onPress).toHaveBeenCalledOnce()
        expect(actions[0].onPress).not.toHaveBeenCalled()
        actionsA11y(actions).onAccessibilityAction({ nativeEvent: { actionName: 'activate' } })
        expect(actions[0].onPress).not.toHaveBeenCalled()
    })
})

describe('labelOf', () => {
    it('says only the parts that show', () => {
        expect(labelOf('Projects', false, '', undefined, 'Jan 2')).toBe('Projects Jan 2')
    })
})
