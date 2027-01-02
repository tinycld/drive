import type { PreviewAction } from '@tinycld/core/client/file-viewer/types'
import { useDb } from '@tinycld/core/client/lib/data-context'
import type { DriveActionFile } from '../client/item-actions'
import { actionFileOf } from '../lib/action-file'
import type { ActionItem } from '../lib/action-item'
import { allowedActions, runPeerAction, usePeerActionsStore } from '../lib/peer-actions'
import { actionsFor, resolveOpenAction } from '../lib/resolve-open-action'

function useAllowedActions() {
    const actions = usePeerActionsStore(s => s.actions)
    const allowed = usePeerActionsStore(s => s.allowed)
    return allowedActions({ actions, allowed })
}

/** The rows of the menu that other packages give for a file. */
export function usePeerActions(item: ActionItem) {
    const all = useAllowedActions()
    const db = useDb()
    const file = actionFileOf(item)
    if (!file || !db) return []
    return actionsFor(file, all).map(action => ({
        id: action.id,
        icon: action.icon,
        label: action.label,
        run: () => runPeerAction(action, file, db),
    }))
}

/** The button of the preview for the app that opens the file. */
export function usePeerOpener(file: DriveActionFile | null): PreviewAction[] {
    const all = useAllowedActions()
    const db = useDb()
    const opener = file && resolveOpenAction(file, all)
    if (!file || !opener || !db) return []
    return [
        {
            id: opener.id,
            icon: opener.icon,
            label: opener.label,
            onPress: (_, { close }) => {
                if (runPeerAction(opener, file, db)) close()
            },
        },
    ]
}
