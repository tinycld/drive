import type { Db } from '@tinycld/core/client/lib/data'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { actionFileOf } from './action-file'
import type { ActionItem } from './action-item'
import { allowedActions, runPeerAction, usePeerActionsStore } from './peer-actions'
import { resolveOpenAction } from './resolve-open-action'

/**
 * Opens a file in the app of another package, or else in the preview. The preview waits for no package, and a package
 * that comes later changes no page: its button shows in the preview.
 */
export function openFile(item: ActionItem, db: Db | null) {
    const file = actionFileOf(item)
    if (!file) return
    const opener = resolveOpenAction(file, allowedActions(usePeerActionsStore.getState()))
    if (db && opener && runPeerAction(opener, file, db)) return
    useDriveUIStore.getState().openPreview(file.id)
}
