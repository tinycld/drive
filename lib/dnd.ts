/** A folder that takes a drag. Null is My Files. */
export interface DropFolder {
    folder: string | null
    /** The folders above it that the screen knows. The server checks the whole path again. */
    above: readonly string[]
}

interface Dragged {
    id: string
    parent: string | null | undefined
}

/**
 * The items that a drop moves: those that are not in the folder already. None when the folder is one of the drag, or is
 * below one: a folder does not take itself.
 */
export function movableIds(items: readonly Dragged[], { folder, above }: DropFolder) {
    const path = new Set(folder === null ? above : [...above, folder])
    if (items.some(item => path.has(item.id))) return []
    return items.filter(item => (item.parent || null) !== folder).map(item => item.id)
}

// The menu of a row opens after this time of a press that does not move (`ContextMenu` of core)
const MENU_HOLD_MS = 400

/** A press on a device that moves first after the menu opened is no drag. */
export const isMenuHold = (pressedAt: number, movedAt: number) =>
    movedAt - pressedAt >= MENU_HOLD_MS
