import { useDb } from '@tinycld/core/client/lib/data-context'
import { useEffect } from 'react'
import { actionFileOf } from '../lib/action-file'
import type { ActionItem } from '../lib/action-item'
import { loadPeerActions, usePeerActionsStore } from '../lib/peer-actions'
import { actionsFor } from '../lib/resolve-open-action'

/** The rows of the menu that other packages give for a file. */
export function usePeerActions(item: ActionItem) {
    const all = usePeerActionsStore(s => s.actions)
    const db = useDb()
    useEffect(() => {
        void loadPeerActions()
    }, [])
    const file = actionFileOf(item)
    if (!file || !db) return []
    return actionsFor(file, all).map(({ id, icon, label, onPress }) => ({
        id,
        icon,
        label,
        run: () => onPress(file, { db }),
    }))
}
