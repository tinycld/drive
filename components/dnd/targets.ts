// The folders that take a drag and the lists that scroll for one, with their places in the window
import type { ViewInstance } from 'react-native'
import type { ActionItem } from '../../lib/action-item'
import { type DropFolder, movableIds } from '../../lib/dnd'
import { contains, type Point, type Rect } from '../../lib/marquee'

export interface Target {
    view: () => ViewInstance | null
    folder: () => DropFolder
    /** A row of the list: the list clips it. */
    isRow: boolean
    rect?: Rect | null
}

export interface List {
    view: () => ViewInstance | null
    scrollBy: (delta: number) => void
    offset: () => number
    rect?: Rect | null
}

export const targets = new Map<string, Target>()
export const lists = new Map<string, List>()

/** The place of a view in the window. Null for a view that does not show, such as one of a page behind another. */
export function measure(view: ViewInstance | null) {
    return new Promise<Rect | null>(resolve => {
        if (!view) return resolve(null)
        view.measureInWindow((left, top, width, height) => {
            if (!width || !height) return resolve(null)
            resolve({ left, top, right: left + width, bottom: top + height })
        })
    })
}

export async function measureAll() {
    await Promise.all(
        [...targets.values(), ...lists.values()].map(async entry => {
            entry.rect = await measure(entry.view())
        })
    )
}

export const shownList = () => [...lists.values()].find(list => list.rect) ?? null

/** The key of the target at this point that takes the items, or null. */
export function targetAt(point: Point, items: readonly ActionItem[]) {
    const list = shownList()?.rect
    for (const [key, target] of targets) {
        if (!target.rect || !contains(target.rect, point)) continue
        if (target.isRow && list && !contains(list, point)) continue
        return movableIds(items, target.folder()).length > 0 ? key : null
    }
    return null
}
