import { create } from '@tinycld/core/client/lib/store'
import { Platform } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import type { ActionItem } from '../../lib/action-item'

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
    /** The item under that press, or null. */
    heldId: string | null
    set: (drag: Drag | null) => void
    setOver: (over: string | null) => void
    hold: (id: string) => void
}

export const useDragStore = create<DragState>()(set => ({
    drag: null,
    over: null,
    isHeld: false,
    heldId: null,
    set: drag => set(drag ? { drag } : { drag: null, over: null, isHeld: false, heldId: null }),
    setOver: over => set({ over }),
    hold: heldId => set({ isHeld: true, heldId }),
}))

// A finger that drags would scroll the list too. The web scrolls with a wheel during a drag, so it keeps its scroll
export const useIsListHeld = () => useDragStore(s => s.isHeld) && Platform.OS !== 'web'

// For the type of a row (`held-type.ts`). The web has no use for it: the pointer of a drag is the window's
export const useHeldRowId = () => {
    const heldId = useDragStore(s => s.heldId)
    return Platform.OS === 'web' ? null : heldId
}
