import { create } from '@tinycld/core/client/lib/store'
import { Platform } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import type { ActionItem } from '../../lib/action-item'
import { drawDistanceFor } from './held-window'

export interface Drag {
    items: ActionItem[]
    /** The item under the press: the preview copies it. */
    source: DriveItem
    view: 'list' | 'grid'
    /** Where the pointer is. */
    x: number
    y: number
    /** Where the press was in the source, and the size of the source. */
    grabX: number
    grabY: number
    width: number
    height: number
}

interface DragState {
    drag: Drag | null
    /** The target that takes the drag, or null. */
    over: string | null
    /** A press that can drag: until its end the list of a device must not scroll with it. */
    isHeld: boolean
    set: (drag: Drag | null) => void
    setOver: (over: string | null) => void
    hold: () => void
}

export const useDragStore = create<DragState>()(set => ({
    drag: null,
    over: null,
    isHeld: false,
    set: drag => set(drag ? { drag } : { drag: null, over: null, isHeld: false }),
    setOver: over => set({ over }),
    hold: () => set({ isHeld: true }),
}))

// A finger that drags would scroll the list too. The web scrolls with a wheel during a drag, so it keeps its scroll
export const useIsListHeld = () => useDragStore(s => s.isHeld) && Platform.OS !== 'web'

/** For the `drawDistance` of a list. The web keeps the default of FlashList: the pointer of a drag is the window's */
export function useListDrawDistance() {
    const isHeld = useIsListHeld()
    return Platform.OS === 'web' ? undefined : drawDistanceFor(isHeld)
}
