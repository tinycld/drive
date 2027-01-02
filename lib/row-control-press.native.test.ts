// @vitest-environment happy-dom
// On a device the menu of a row opens by its own timer, which watches each touch of the row. A long press on a button of
// the row must not start it: the release is a press of the button, so the gesture would do two things

import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StarButton } from '../components/list/RowButtons'

type Touch = (event: unknown) => void

// Node cannot load the native files. A view and a press are an element each, with the touch events that go up the tree
vi.mock('react-native', async () => {
    const { createElement } = await import('react')
    const element = (props: Record<string, unknown>) =>
        createElement(
            'div',
            {
                'aria-label': props.accessibilityLabel as string,
                onTouchStart: props.onTouchStart as Touch,
            },
            props.children as never
        )
    return {
        Platform: { OS: 'ios', select: (of: Record<string, unknown>) => of.ios },
        View: element,
        Pressable: element,
        useWindowDimensions: () => ({ width: 390, height: 844 }),
    }
})
vi.mock('lucide-react-native', () => ({ Users: () => null, Star: () => null }))

/** The touches that reach the row from a touch of `label` in it. */
function touchesOfRow(label: string) {
    const row = vi.fn()
    const view = render(
        createElement(
            'div',
            { onTouchStart: row },
            createElement('div', { 'aria-label': 'name' }),
            createElement(StarButton, {
                isVisible: true,
                name: 'a.txt',
                isStarred: false,
                onPress: () => {},
            })
        )
    )
    fireEvent.touchStart(view.getByLabelText(label))
    return row.mock.calls.length
}

afterEach(cleanup)

describe('a touch in a row of a device', () => {
    it('reaches the row from its name, so that a long press opens the menu', () => {
        expect(touchesOfRow('name')).toBe(1)
    })

    it('does not reach the row from the star, whose press the release is', () => {
        expect(touchesOfRow('Star a.txt')).toBe(0)
    })
})
