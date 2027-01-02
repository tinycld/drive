import { useState } from 'react'
import { actionsA11y, moreLabelOf, type RowAction } from '../lib/row-access'
import type { DriveItem } from './use-items'
import type { RowList } from './use-row-list'

/** The star and the menu of a row: for its buttons, and for a screen reader as actions of the row. */
export function useRowActions(item: DriveItem, list: RowList, isStarred: boolean) {
    // By the item: a list gives a row to another record
    const [menuFor, setMenuFor] = useState<string | null>(null)
    const canStar = list.canWrite && !list.isTrash && !list.unstarrable.has(item.id)
    const star: RowAction = {
        name: 'star',
        label: isStarred ? `Unstar ${item.name}` : `Star ${item.name}`,
        onPress: () => list.toggleStar(item.id),
    }
    const more: RowAction = {
        name: 'more',
        label: moreLabelOf(item.name),
        onPress: () => setMenuFor(item.id),
    }
    return {
        canStar,
        a11y: actionsA11y(canStar ? [star, more] : [more]),
        menu: {
            isOpen: menuFor === item.id,
            onOpenChange: (isOpen: boolean) => setMenuFor(isOpen ? item.id : null),
        },
    }
}
