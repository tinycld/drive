// On a device the events of a touch go to the view that got it, so the list must not give the row of a drag to another
// item when an edge scroll takes it far from the screen. This runs the part of FlashList that gives rows their views.
// It does not prove that the lists pass the type, or what a device does with the touch

import { RecyclerViewManager } from '@shopify/flash-list/dist/recyclerview/RecyclerViewManager'
import { describe, expect, it, vi } from 'vitest'
import { itemTypeOf } from '../components/dnd/held-type'

// Node cannot load the native files
vi.mock('react-native', () => ({
    Platform: { OS: 'ios', constants: { reactNativeVersion: { major: 0, minor: 88 } } },
    PixelRatio: {
        get: () => 2,
        roundToNearestPixel: (size: number) => size,
        getPixelSizeForLayoutSize: (size: number) => size * 2,
    },
    I18nManager: { isRTL: false },
}))

const ROWS = 9500
const HEIGHT = 56
const SOURCE = 'i8'
// The edge scroll of a drag
const STEP = 14
const FAR = 20_000

const rows = Array.from({ length: ROWS }, (_, index) => ({ id: `i${index}` }))

function list(columns: number) {
    let heldId: string | null = null
    let data = rows
    const props = () => ({
        data,
        numColumns: columns,
        keyExtractor: (row: { id: string }) => row.id,
        getItemType: (row: { id: string }) => itemTypeOf('row', row.id, heldId),
        renderItem: () => null,
    })
    const manager = new RecyclerViewManager(props())
    manager.updateLayoutParams({ width: 400, height: 700 }, 0)
    const measure = () =>
        manager.modifyChildrenLayout(
            [...manager.getRenderStack().values()].map(({ index }) => ({
                index,
                dimensions: { width: 400 / columns, height: HEIGHT },
            })),
            data.length
        )
    while (!manager.getIsFirstLayoutComplete()) measure()
    manager.isFirstPaintOnUiComplete = true
    const scrollTo = (offset: number) => {
        manager.updateScrollOffset(offset)
        measure()
    }
    scrollTo(0)
    return {
        scrollTo,
        drawn: () => manager.getRenderStack().size,
        keyOf: (id: string) =>
            [...manager.getRenderStack()].find(([, row]) => row.stableId === id)?.[0],
        hold: (id: string | null) => {
            heldId = id
            measure()
        },
        change: (next: typeof rows) => {
            data = next
            manager.updateProps(props())
            manager.processDataUpdate()
        },
    }
}

const offsets = (from: number, to: number) => {
    const count = Math.floor(Math.abs(to - from) / STEP) + 1
    return Array.from({ length: count }, (_, step) => from + step * STEP * Math.sign(to - from))
}

describe.each([1, 3])('the row of a drag in a list of %i columns', columns => {
    it('keeps its view, and no other row is drawn for it', () => {
        const shown = list(columns)
        const key = shown.keyOf(SOURCE)
        const normal = shown.drawn()
        let most = 0
        const views = new Set<string | undefined>()

        shown.hold(SOURCE)
        const atPress = shown.drawn()
        for (const offset of [...offsets(0, FAR), ...offsets(FAR, 0), ...offsets(0, FAR)]) {
            shown.scrollTo(offset)
            views.add(shown.keyOf(SOURCE))
            most = Math.max(most, shown.drawn())
        }
        shown.hold(null)
        for (const offset of offsets(FAR, FAR + 2000)) shown.scrollTo(offset)

        expect(key).toBeDefined()
        expect([...views]).toEqual([key])
        expect(atPress).toBe(normal)
        // The row of the drag, and the rows of one line that come and go
        expect(most).toBeLessThanOrEqual(normal + columns + 1)
        expect(shown.drawn()).toBeLessThanOrEqual(normal + columns + 1)
        expect(shown.keyOf(SOURCE)).toBeUndefined()
    })

    it('keeps its view when a row comes above it near the screen', () => {
        const shown = list(columns)
        const key = shown.keyOf(SOURCE)
        shown.hold(SOURCE)
        shown.change([{ id: 'new' }, ...rows])
        expect(shown.keyOf(SOURCE)).toBe(key)
    })
})
