import { useFerrobase } from '@ferrobase/client/react'
import { useState } from 'react'
import type { ActionItem } from '../lib/action-item'
import { movableIds } from '../lib/dnd'
import { useDriveLevel } from './use-drive-rights'
import { usePlaceItem } from './use-place-item'

/** The folder that the user chose: null is My Files, undefined is no choice. */
export function useChooseFolder(
    mode: 'move' | 'copy' | 'restore',
    items: ActionItem[],
    close: () => void
) {
    const { userId } = useFerrobase()
    const place = usePlaceItem()
    // A guest has no My Files, also for an item that has them as owner for a moment
    const { isGuest } = useDriveLevel()
    const isOwn = !isGuest && items.every(item => item.ownerId === userId)
    const [selected, select] = useState<string | null | undefined>(() => {
        // A copy is the user's own item, so My Files can always take it
        const [first, ...more] = items
        if (mode === 'copy') return isOwn && more.length === 0 ? first?.parent || null : null
        return isOwn ? null : undefined
    })
    const confirm = () => {
        if (selected === undefined) return
        // An item that is in the folder already does not move
        const moved =
            mode === 'move' ? movableIds(items, { folder: selected, above: [] }) : undefined
        const chosen = moved ? items.filter(item => moved.includes(item.id)) : items
        place[mode]({ items: chosen, parent: selected })
        close()
    }
    return { selected, select, confirm, isOwn }
}
