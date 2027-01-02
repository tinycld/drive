import { useDb } from '@tinycld/core/client/lib/data-context'
import { useEffect } from 'react'
import { actionFileOf } from '../lib/action-file'
import type { ActionItem } from '../lib/action-item'
import { loadPeerActions, runPeerAction, usePeerActionsStore } from '../lib/peer-actions'
import { actionsFor } from '../lib/resolve-open-action'

/** The rows of the menu that other packages give for a file. */
export function usePeerActions(item: ActionItem) {
    const all = usePeerActionsStore(s => s.actions)
    const closed = usePeerActionsStore(s => s.closed)
    const db = useDb()
    useEffect(() => {
        void loadPeerActions()
    }, [])
    const file = actionFileOf(item)
    if (!file || !db) return []
    const open = all.filter(action => !closed.has(action.peer))
    return actionsFor(file, open).map(action => ({
        id: action.id,
        icon: action.icon,
        label: action.label,
        run: () => runPeerAction(action, file, db),
    }))
}
