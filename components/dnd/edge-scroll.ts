// A pointer near the top or the bottom of the list scrolls it, for a drag and for the box that selects
import type { Point } from '../../lib/marquee'
import { shownList } from './targets'

const BAND = 48
const STEP = 14
const EVERY_MS = 16

let timer: ReturnType<typeof setInterval> | undefined

function deltaAt({ x, y }: Point) {
    const rect = shownList()?.rect
    if (!rect || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return 0
    if (y < rect.top + BAND) return -STEP
    return y > rect.bottom - BAND ? STEP : 0
}

export function stopEdgeScroll() {
    clearInterval(timer)
    timer = undefined
}

/** Call it for each move. `after` runs after each step of the scroll. */
export function edgeScroll(point: () => Point, after: () => void) {
    if (timer !== undefined || deltaAt(point()) === 0) return
    timer = setInterval(() => {
        const delta = deltaAt(point())
        if (delta === 0) return stopEdgeScroll()
        shownList()?.scrollBy(delta)
        after()
    }, EVERY_MS)
}
