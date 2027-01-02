// One drag at a time, from its start to its drop. All that the drag needs is here and in the store, not in the component
// of its row. On a device the touch events still go to the view of that row, so the list keeps it (`held-type.ts`), and a
// row that is removed all the same ends its drag (`use-row-hold.ts`)
import { Platform, type ViewInstance } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import type { ActionItem } from '../../lib/action-item'
import { isMenuHold, movableIds } from '../../lib/dnd'
import type { Point } from '../../lib/marquee'
import { markDragPress } from './drag-press'
import { type Drag, useDragStore } from './drag-store'
import { edgeScroll, stopEdgeScroll } from './edge-scroll'
import { measure, measureAll, targetAt, targets } from './targets'

// A finger moves this far before the drag of a device shows
const DEVICE_SLOP = 10

interface Start {
    /** The row or card that holds, from `useRowHold`. */
    owner: object
    items: ActionItem[]
    source: DriveItem
    view: Drag['view']
    sourceView: ViewInstance | null
    /** Where the press was. */
    press: Point
    onDrop: (items: ActionItem[], folder: string | null, name: string) => void
}

interface Running extends Start {
    pointer: Point
    pressedAt: number
    isShown: boolean
    size: { grabX: number; grabY: number; width: number; height: number } | null
}

let running: Running | null = null

function show() {
    if (!running?.isShown || !running.size) return
    const { items, source, view, pointer, size } = running
    useDragStore.getState().set({ items, source, view, ...pointer, ...size })
}

function hitTest() {
    if (!running) return
    useDragStore.getState().setOver(targetAt(running.pointer, running.items))
}

export function startDrag(start: Start) {
    const pressedAt = Date.now()
    const drag: Running = {
        ...start,
        pointer: start.press,
        pressedAt,
        // On the web a drag starts with a move. On a device it starts with a hold, and shows with the first move
        isShown: Platform.OS === 'web',
        size: null,
    }
    running = drag
    useDragStore.getState().hold(start.source.id)
    void Promise.all([measure(start.sourceView), measureAll()]).then(([rect]) => {
        if (running !== drag || !rect) return
        drag.size = {
            grabX: drag.press.x - rect.left,
            grabY: drag.press.y - rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
        }
        show()
        hitTest()
    })
}

export function moveDrag(pointer: Point) {
    if (!running) return
    running.pointer = pointer
    if (!running.isShown) {
        const { press, pressedAt } = running
        if (Math.hypot(pointer.x - press.x, pointer.y - press.y) < DEVICE_SLOP) return
        // The menu of the row is open: this press is not a drag
        if (isMenuHold(pressedAt, Date.now())) return cancelDrag()
        running.isShown = true
    }
    show()
    hitTest()
    edgeScroll(
        () => running?.pointer ?? pointer,
        () => void measureAll().then(hitTest)
    )
}

export function cancelDrag() {
    if (running) markDragPress(running.source.id, Date.now())
    running = null
    stopEdgeScroll()
    useDragStore.getState().set(null)
}

/** Ends the drag of this row. The drag of another row stays. */
export function releaseDrag(owner: object) {
    if (running?.owner === owner) cancelDrag()
}

/** True for a drag that showed: else the press is a tap. */
export function endDrag(pointer: Point) {
    const drag = running
    if (!drag) return true
    if (!drag.isShown) {
        running = null
        useDragStore.getState().set(null)
        return isMenuHold(drag.pressedAt, Date.now())
    }
    drag.pointer = pointer
    cancelDrag()
    // The list can have moved since the last measure
    void measureAll().then(() => {
        const key = targetAt(pointer, drag.items)
        const target = key ? targets.get(key) : undefined
        if (!target) return
        const folder = target.folder()
        const moved = new Set(movableIds(drag.items, folder))
        drag.onDrop(
            drag.items.filter(item => moved.has(item.id)),
            folder.folder,
            target.name()
        )
    })
    return true
}
