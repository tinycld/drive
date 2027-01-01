/** The geometry of the box that selects. All points and rects are of the window. */
export interface Point {
    x: number
    y: number
}

export interface Rect {
    left: number
    top: number
    right: number
    bottom: number
}

export interface ItemRect {
    id: string
    rect: Rect
}

/** A press on empty space that moves less than this is a click. */
export const DRAG_THRESHOLD_PX = 4

export const normalizeRect = (a: Point, b: Point): Rect => ({
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
})

/** A shared edge is no overlap: the box must cover a part of the item. */
export const rectsIntersect = (a: Rect, b: Rect) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

export const contains = (rect: Rect, { x, y }: Point) =>
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

interface Marquee {
    itemRects: readonly ItemRect[]
    marquee: Rect
    /** ⌘ or Ctrl at the start: the box adds to `base`. */
    additive: boolean
    /** The selection at the start of the drag. */
    base: readonly string[]
}

export function marqueeSelection({ itemRects, marquee, additive, base }: Marquee) {
    const next = new Set(additive ? base : [])
    for (const { id, rect } of itemRects) {
        if (rectsIntersect(marquee, rect)) next.add(id)
    }
    return [...next]
}

export function sameSelection(a: readonly string[], b: readonly string[]) {
    const ids = new Set(b)
    return a.length === b.length && a.every(id => ids.has(id))
}
