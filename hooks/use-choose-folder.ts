import { useFerrobase } from '@ferrobase/client/react'
import { useState } from 'react'
import type { ActionItem } from '../lib/action-item'
import { usePlaceItem } from './use-place-item'

/** The folder that the user chose: null is My Files, undefined is no choice. */
export function useChooseFolder(
    mode: 'move' | 'copy' | 'restore',
    item: ActionItem,
    close: () => void
) {
    const { userId } = useFerrobase()
    const place = usePlaceItem()
    const isOwn = item.ownerId === userId
    const [selected, select] = useState<string | null | undefined>(() => {
        // A copy is the user's own item, so My Files can always take it
        if (mode === 'copy') return isOwn ? item.parent || null : null
        return isOwn ? null : undefined
    })
    const confirm = () => {
        if (selected === undefined) return
        place[mode]({ item, parent: selected })
        close()
    }
    return { selected, select, confirm }
}
