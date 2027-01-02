// Which folder a drop at a point goes into
import { type DropFolder, movableIds } from './dnd'
import { contains, type Point, type Rect } from './marquee'

export interface DropTarget {
    /** A row of the list: the list clips it. */
    isRow: boolean
    /** A higher one is in front, such as the drawer above its page. */
    front: number
    /** False for one that the person does not see, such as one of a page behind another or of a closed drawer. */
    isSeen: () => boolean
    folder: () => DropFolder
    rect?: Rect | null
}

interface Dragged {
    id: string
    parent: string | null | undefined
}

/** The key of the target at this point that takes the items, or null. */
export function targetKeyAt(
    point: Point,
    items: readonly Dragged[],
    targets: ReadonlyMap<string, DropTarget>,
    list: Rect | null | undefined
) {
    let found: [string, DropTarget] | null = null
    for (const [key, target] of targets) {
        if (!target.isSeen() || !target.rect || !contains(target.rect, point)) continue
        if (target.isRow && list && !contains(list, point)) continue
        if (!found || target.front > found[1].front) found = [key, target]
    }
    if (!found) return null
    const [key, target] = found
    return movableIds(items, target.folder()).length > 0 ? key : null
}
