// The folders that take a drag and the lists that scroll for one, with their places in the window
import type { ViewInstance } from 'react-native'
import type { ActionItem } from '../../lib/action-item'
import { type DropTarget, targetKeyAt } from '../../lib/drop-targets'
import type { Point, Rect } from '../../lib/marquee'

export interface Target extends DropTarget {
    view: () => ViewInstance | null
    /** The name of the folder, for the message after the drop. */
    name: () => string
}

export interface List {
    view: () => ViewInstance | null
    isSeen: () => boolean
    scrollBy: (delta: number) => void
    offset: () => number
    rect?: Rect | null
}

export const targets = new Map<string, Target>()
export const lists = new Map<string, List>()

/** The place of a view in the window. Null for a view with no size. A view that the person does not see can have one. */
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
            entry.rect = entry.isSeen() ? await measure(entry.view()) : null
        })
    )
}

export const shownList = () => [...lists.values()].find(list => list.rect) ?? null

/** The key of the target at this point that takes the items, or null. */
export const targetAt = (point: Point, items: readonly ActionItem[]) =>
    targetKeyAt(point, items, targets, shownList()?.rect)
