import { create } from '@tinycld/core/client/lib/store'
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
    set: (drag: Drag | null) => void
    setOver: (over: string | null) => void
}

export const useDragStore = create<DragState>()(set => ({
    drag: null,
    over: null,
    set: drag => set(drag ? { drag } : { drag: null, over: null }),
    setOver: over => set({ over }),
}))
