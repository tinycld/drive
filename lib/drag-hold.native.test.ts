// @vitest-environment happy-dom
// On a device the events of a touch go to the row that got it. A row that leaves the screen gets none, so its drag ends

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startDrag } from '../components/dnd/drag-controller'
import { useDragStore } from '../components/dnd/drag-store'
import { useRowHold } from '../components/dnd/use-row-hold'
import type { DriveItem } from '../hooks/use-items'

// Node cannot load the native files
vi.mock('react-native', () => ({
    Platform: { OS: 'ios' },
    AppState: { addEventListener: () => ({ remove: () => {} }) },
}))

const hold = (owner: object) =>
    startDrag({
        owner,
        items: [],
        source: { id: 'a' } as DriveItem,
        view: 'grid',
        sourceView: null,
        press: { x: 0, y: 0 },
        onDrop: () => {},
    })

const isHeld = () => useDragStore.getState().isHeld

afterEach(() => {
    cleanup()
    useDragStore.getState().set(null)
})

describe('the hold of a row', () => {
    it('ends when the row that holds leaves the screen', () => {
        const row = renderHook(() => useRowHold())
        hold(row.result.current)
        expect(isHeld()).toBe(true)
        row.unmount()
        expect(isHeld()).toBe(false)
    })

    it('stays when another row leaves the screen', () => {
        const row = renderHook(() => useRowHold())
        const other = renderHook(() => useRowHold())
        hold(row.result.current)
        other.unmount()
        expect(isHeld()).toBe(true)
    })
})
