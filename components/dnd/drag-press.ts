// The browser gives a click after a drag, on the row that the drag started from. That click selects and opens nothing
const RELEASE_MS = 300

let dragged: { id: string; until: number } | null = null

export function markDragPress(id: string, now: number) {
    dragged = { id, until: now + RELEASE_MS }
}

export function consumeDragPress(id: string, now: number) {
    const isRelease = dragged !== null && dragged.id === id && now < dragged.until
    if (isRelease) dragged = null
    return isRelease
}
