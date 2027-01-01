import { consumeContextMenuPressSuppression } from '@tinycld/core/client/components/context-menu-press-guard'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useDb } from '@tinycld/core/client/lib/data-context'
import type { GestureResponderEvent } from 'react-native'
import { consumeDragPress } from '../components/dnd/drag-press'
import { createClicks, DOUBLE_CLICK_MS } from '../lib/double-click'
import { openFile } from '../lib/open-file'
import { clickAction, type Modifiers, pressDownAction } from '../lib/selection-gesture'
import { useDetailsStore } from '../stores/details-store'
import { selectedOf, useSelectionStore } from '../stores/selection-store'
import type { DrivePage } from './use-drive-page'
import type { DriveItem } from './use-items'
import { listKeyOf } from './use-selection'

const isSecondClick = createClicks()
// The details of one click. A second click within the time takes it back, so the list does not move under it
let pendingDetails: ReturnType<typeof setTimeout> | undefined

function modifiersOf(event: GestureResponderEvent | undefined): Modifiers {
    // The event of the web is a mouse event. A device has no such keys
    const keys = (event?.nativeEvent ?? {}) as {
        metaKey?: boolean
        ctrlKey?: boolean
        shiftKey?: boolean
    }
    return { meta: Boolean(keys.metaKey || keys.ctrlKey), shift: Boolean(keys.shiftKey) }
}

// The web gives the press of a key the event of the browser itself, with no `nativeEvent`
function keyOf(event: GestureResponderEvent | undefined) {
    const raw = event as unknown as { key?: string; nativeEvent?: { key?: string } } | undefined
    return raw?.nativeEvent?.key ?? raw?.key
}

/**
 * A press of a row or a card. In a wide window one click selects and a double click opens. A phone opens with one press,
 * and has no selection by press.
 */
export function useRowPress(item: DriveItem, page: DrivePage) {
    const isPhone = useBreakpoint() === 'mobile'
    const db = useDb()
    const listKey = listKeyOf(page)
    const isSelected = useSelectionStore(s => selectedOf(s, listKey).includes(item.id))
    const isFocused = useSelectionStore(s => s.listKey === listKey && s.focus === item.id)
    const opensFolder = item.isFolder && !page.isTrash
    const showDetails = () => {
        if (page.hasSidePanel) useDetailsStore.getState().show(item.id)
    }
    const open = () => {
        if (opensFolder) page.open(item.id)
        // A file in the trash does not open, and one with no content has nothing to show
        else if (page.isTrash || !item.file) showDetails()
        else void openFile(item, db)
    }

    // The finger that lifts after a long press, or after a drag, is no tap
    const isRelease = () => {
        const now = Date.now()
        return consumeDragPress(item.id, now) || consumeContextMenuPressSuppression(now)
    }

    const select = (mods: Modifiers) => {
        const store = useSelectionStore.getState()
        const action = clickAction(item.id, mods, selectedOf(store, listKey))
        if (action === 'toggle') store.toggle(listKey, item.id)
        if (action === 'single') store.select(listKey, item.id)
        if (action === 'range') {
            const order = page.items.map(row => row.id)
            store.range(listKey, order, item.id)
        }
    }

    const pressIn = (event?: GestureResponderEvent) => {
        const store = useSelectionStore.getState()
        const action = pressDownAction(item.id, modifiersOf(event), selectedOf(store, listKey))
        if (action === 'single') store.select(listKey, item.id)
    }

    const click = (event?: GestureResponderEvent) => {
        if (isRelease()) return
        clearTimeout(pendingDetails)
        // Enter on the focused row opens it, as a double click does
        if (keyOf(event) === 'Enter') {
            useSelectionStore.getState().select(listKey, item.id)
            open()
            return
        }
        const mods = modifiersOf(event)
        select(mods)
        if (mods.meta || mods.shift) return
        // The time of the click itself: a render can delay the call of the second one
        if (isSecondClick(item.id, event?.timeStamp || Date.now())) open()
        else pendingDetails = setTimeout(showDetails, DOUBLE_CLICK_MS)
    }

    // The press of the part of a row that drags: on a device it takes the touch, so the row gets no press
    const tap = () => {
        if (!isPhone) {
            pressIn()
            click()
        } else if (!isRelease()) open()
    }

    return {
        isSelected,
        isFocused,
        onPressIn: isPhone ? undefined : pressIn,
        onPress: isPhone ? tap : click,
        tap,
    }
}
