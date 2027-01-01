import { useCallback, useRef, useState } from 'react'
import type { ViewInstance } from 'react-native'
import { edgeScroll, stopEdgeScroll } from '../components/dnd/edge-scroll'
import { measureAll, shownList } from '../components/dnd/targets'
import {
    DRAG_THRESHOLD_PX,
    type ItemRect,
    marqueeSelection,
    normalizeRect,
    type Rect,
    sameSelection,
} from '../lib/marquee'
import { selectedOf, useSelectionStore } from '../stores/selection-store'

// A press on these is not a press on empty space
const NOT_EMPTY = '[data-drive-item-id], button, [role="button"], input'

function itemRects(container: HTMLElement): ItemRect[] {
    const elements = [...container.querySelectorAll<HTMLElement>('[data-drive-item-id]')]
    return elements.map(element => ({
        id: element.dataset.driveItemId ?? '',
        rect: element.getBoundingClientRect(),
    }))
}

/** Follows one press on empty space, until its release. */
function follow(container: HTMLElement, event: MouseEvent, listKey: string, draw: Draw) {
    const start = { x: event.clientX, y: event.clientY }
    const startOffset = shownList()?.offset() ?? 0
    const base = selectedOf(useSelectionStore.getState(), listKey)
    const additive = event.metaKey || event.ctrlKey
    let current = start
    let isDrawing = false
    let isOver = false

    const update = () => {
        // The scroll at an edge asks for a frame, and a busy page draws it after the release
        if (isOver) return
        const bounds = container.getBoundingClientRect()
        // The start stays on its place in the list, also when the list scrolled
        const scrolled = (shownList()?.offset() ?? 0) - startOffset
        const marquee = normalizeRect({ x: start.x, y: start.y - scrolled }, current)
        const store = useSelectionStore.getState()
        const next = marqueeSelection({
            itemRects: itemRects(container),
            marquee,
            additive,
            base,
        })
        if (!sameSelection(next, selectedOf(store, listKey))) store.set(listKey, next)
        draw({
            left: marquee.left - bounds.left,
            top: marquee.top - bounds.top,
            right: marquee.right - bounds.left,
            bottom: marquee.bottom - bounds.top,
        })
    }

    const move = (moved: MouseEvent) => {
        current = { x: moved.clientX, y: moved.clientY }
        const distance = Math.hypot(current.x - start.x, current.y - start.y)
        if (!isDrawing && distance < DRAG_THRESHOLD_PX) return
        isDrawing = true
        update()
        edgeScroll(
            () => current,
            () => requestAnimationFrame(update)
        )
    }
    const up = () => {
        // A click on empty space ends the selection
        if (!isDrawing && !additive) useSelectionStore.getState().clear()
        stop()
    }
    const stop = () => {
        isOver = true
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        stopEdgeScroll()
        draw(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    void measureAll()
    return stop
}

type Draw = (rect: Rect | null) => void

/** The box that selects, from a press on empty space of the list. Only the web has a mouse for it. */
export function useMarquee(listKey: string, isEnabled: boolean) {
    const [rect, setRect] = useState<Rect | null>(null)
    const latest = useRef({ listKey, isEnabled })
    latest.current = { listKey, isEnabled }
    const detach = useRef<(() => void) | null>(null)

    // A ref and not an effect: the `View` can mount later than the component of the hook
    const containerRef = useCallback((view: ViewInstance | null) => {
        detach.current?.()
        detach.current = null
        const element: unknown = view
        if (typeof HTMLElement === 'undefined' || !(element instanceof HTMLElement)) return
        let stop: (() => void) | undefined
        const down = (event: MouseEvent) => {
            const target = event.target
            if (!latest.current.isEnabled || event.button !== 0) return
            if (target instanceof Element && target.closest(NOT_EMPTY)) return
            // No selection of text from the drag
            event.preventDefault()
            stop?.()
            stop = follow(element, event, latest.current.listKey, setRect)
        }
        // A picture of a row must not start the drag of the browser
        const dragStart = (event: Event) => event.preventDefault()
        element.addEventListener('mousedown', down, true)
        element.addEventListener('dragstart', dragStart)
        detach.current = () => {
            element.removeEventListener('mousedown', down, true)
            element.removeEventListener('dragstart', dragStart)
            stop?.()
        }
    }, [])

    return { rect, containerRef }
}
