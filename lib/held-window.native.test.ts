// On a device the events of a touch go to the view that got it, and Android drops them when that view is gone. So the
// list must not give the row of a drag to another item when an edge scroll takes it far from the screen. This runs the
// part of FlashList that chooses the rows it keeps

import { ConsecutiveNumbers } from '@shopify/flash-list/dist/recyclerview/helpers/ConsecutiveNumbers'
import { RVEngagedIndicesTrackerImpl } from '@shopify/flash-list/dist/recyclerview/helpers/EngagedIndicesTracker'
import { describe, expect, it, vi } from 'vitest'
import { drawDistanceFor } from '../components/dnd/held-window'

// Node cannot load the native files
vi.mock('react-native', () => ({
    Platform: { OS: 'ios', constants: { reactNativeVersion: { major: 0, minor: 88 } } },
}))

const ROW = 40
const ROWS = 900
const SCREEN = 600
const SOURCE = 800
const SOURCE_AT = SOURCE * ROW

const layout = {
    isHorizontal: () => false,
    getWindowsSize: () => ({ width: 400, height: SCREEN }),
    getLayoutSize: () => ({ width: 400, height: ROWS * ROW }),
    getVisibleLayouts: (start: number, end: number) =>
        new ConsecutiveNumbers(Math.floor(start / ROW), Math.min(ROWS - 1, Math.floor(end / ROW))),
}

/** An edge scroll to the top and back. Gives true when the row of the source stayed at each step. */
function keepsSource(isHeld: boolean) {
    const tracker = new RVEngagedIndicesTrackerImpl()
    let rows = new ConsecutiveNumbers(0, 0)
    const scrollTo = (offset: number, speed: number) => {
        tracker.drawDistance = drawDistanceFor(isHeld)
        rows = tracker.updateScrollOffset(offset, { x: 0, y: speed }, layout as never) ?? rows
        return rows.includes(SOURCE)
    }
    const up = Array.from({ length: SOURCE_AT / 400 + 1 }, (_, step) => SOURCE_AT - step * 400)
    const path = [...up.map(at => [at, -1]), ...up.toReversed().map(at => [at, 1])]
    return path.every(([offset, speed]) => scrollTo(offset, speed))
}

describe('the rows that a list keeps', () => {
    it('has the row of a drag at the top of a long list and back', () => {
        expect(keepsSource(true)).toBe(true)
    })

    it('are the ones near the screen with no drag', () => {
        expect(keepsSource(false)).toBe(false)
    })
})
