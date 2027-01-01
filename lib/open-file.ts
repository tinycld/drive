import type { Db } from '@tinycld/core/client/lib/data'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { actionFileOf } from './action-file'
import type { ActionItem } from './action-item'
import { loadPeerActions } from './peer-actions'
import { resolveOpenAction } from './resolve-open-action'

/** Opens a file in the app of another package, or else in the preview. */
export async function openFile(item: ActionItem, db: Db | null) {
    const file = actionFileOf(item)
    if (!file) return
    const opener = resolveOpenAction(file, await loadPeerActions())
    if (opener && db) opener.onPress(file, { db })
    else useDriveUIStore.getState().openPreview(file.id)
}
