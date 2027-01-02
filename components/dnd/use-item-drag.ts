import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { type DragContext, useDragGesture } from '@tinycld/core/client/lib/gestures'
import { useRef } from 'react'
import { Platform, type ViewInstance } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import { usePlaceItem } from '../../hooks/use-place-item'
import type { RowList } from '../../hooks/use-row-list'
import { listKeyOf } from '../../hooks/use-selection'
import { selectedOf, useSelectionStore } from '../../stores/selection-store'
import { cancelDrag, endDrag, moveDrag, startDrag } from './drag-controller'
import { useRowHold } from './use-row-hold'

// A hold before a finger drags, so that a swipe scrolls the list. The menu of the row opens later, at 400 ms
const HOLD_MS = 200

/**
 * The drag of a row or a card into a folder. `handlers` go on the part with no button of its own, `sourceRef` on the
 * whole row. `onTap` is the press of a device, where the handle takes the touch.
 */
export function useItemDrag(item: DriveItem, list: RowList, onTap: () => void) {
    const isPhone = useBreakpoint() === 'mobile'
    const sourceRef = useRef<ViewInstance | null>(null)
    const owner = useRowHold()
    const { move } = usePlaceItem()
    // The server would refuse the move, so such an item does not drag, and neither does a selection that has one
    const isFixed = useSelectionStore(s => {
        const selected = selectedOf(s, listKeyOf(list))
        if (!selected.includes(item.id)) return list.fixed.has(item.id)
        return selected.some(id => list.fixed.has(id))
    })
    // The list of a phone has the swipe of a row and no drag. Its grid drags a card, after a hold
    const isSwipeList = isPhone && list.viewMode === 'list'

    const start = ({ pointer, deltaX, deltaY }: DragContext) => {
        const selected = new Set(selectedOf(useSelectionStore.getState(), listKeyOf(list)))
        const items = selected.has(item.id)
            ? list.items().filter(row => selected.has(row.id))
            : [item]
        startDrag({
            owner,
            items,
            source: item,
            view: list.viewMode,
            sourceView: sourceRef.current,
            press: { x: pointer.x - deltaX, y: pointer.y - deltaY },
            onDrop: (dropped, parent, to) => move({ items: dropped, parent, to }),
        })
        moveDrag(pointer)
        return true
    }

    const { handlers } = useDragGesture({
        disabled: isSwipeList || list.isTrash || !list.canWrite || isFixed,
        threshold: 5,
        longPressMs: Platform.OS === 'web' ? undefined : HOLD_MS,
        measureTarget: false,
        onDragStart: start,
        onDragMove: ({ pointer }) => moveDrag(pointer),
        onDragEnd: ({ pointer }) => {
            if (!endDrag(pointer)) onTap()
        },
        onDragCancel: cancelDrag,
        onTap,
    })

    return { handlers, sourceRef }
}
