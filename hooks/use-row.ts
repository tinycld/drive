import { selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useCallback } from 'react'
import type { ViewInstance } from 'react-native'
import { useDropTarget } from '../components/dnd/use-drop-target'
import { useItemDrag } from '../components/dnd/use-item-drag'
import type { DropFolder } from '../lib/dnd'
import type { DriveItem } from './use-items'
import { useRowFocus } from './use-row-focus'
import type { RowList } from './use-row-list'
import { useRowPress } from './use-row-press'

function dropFolderOf(item: DriveItem, list: RowList): DropFolder | null {
    if (!item.isFolder || list.isTrash || !list.canWrite) return null
    const isHere = (item.parent || null) === list.folder
    const parents = item.parent ? [item.parent] : []
    return { folder: item.id, above: isHere ? list.above : parents }
}

const toneOf = (isReceiving: boolean, isSelected: boolean, isFocused: boolean) => {
    if (isReceiving) return 'bg-primary/20'
    if (isSelected) return 'bg-primary/10'
    return isFocused ? 'bg-muted' : 'bg-background'
}

/**
 * All that a row or a card does with the pointer. `props` go on its press, `handle` on the part that drags, which has
 * no button of its own.
 */
export function useRow(item: DriveItem, list: RowList) {
    const press = useRowPress(item, list)
    const drag = useItemDrag(item, list, press.tap)
    const drop = useDropTarget(dropFolderOf(item, list), { isRow: true, name: item.name })
    const dropRef = drop.ref
    const sourceRef = drag.sourceRef
    const focusRef = useRowFocus(press.isFocused)
    const ref = useCallback(
        (node: ViewInstance | null) => {
            sourceRef.current = node
            focusRef.current = node
            dropRef(node)
        },
        [sourceRef, focusRef, dropRef]
    )
    return {
        props: {
            ref,
            onPressIn: press.onPressIn,
            onPress: press.onPress,
            // A row of a grid can be selected, a button cannot
            role: 'row' as const,
            ...selectedA11y(press.isSelected),
            // The box that selects finds the rows with this
            dataSet: { driveItemId: item.id },
        },
        handle: drag.handlers,
        tone: toneOf(drop.isReceiving, press.isSelected, press.isFocused),
        isReceiving: drop.isReceiving,
    }
}
