import {
    type RowAction,
    useRowActions as useScreenReaderActions,
} from '@tinycld/core/client/components/use-row-actions'
import { useState } from 'react'
import { moreLabelOf } from '../lib/row-access'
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
    const a11y = useScreenReaderActions(canStar ? [star, more] : [more])
    return {
        canStar,
        a11y,
        menu: {
            isOpen: menuFor === item.id,
            onOpenChange: (isOpen: boolean) => setMenuFor(isOpen ? item.id : null),
        },
    }
}
