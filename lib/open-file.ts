import type { Db } from '@tinycld/core/client/lib/data'
import type { DriveActionFile } from '../client/item-actions'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { actionFileOf } from './action-file'
import type { ActionItem } from './action-item'
import {
    arePeersLoaded,
    loadPeerActions,
    openActions,
    runPeerAction,
    usePeerActionsStore,
} from './peer-actions'
import { resolveOpenAction } from './resolve-open-action'

function runOpener(file: DriveActionFile, db: Db) {
    const opener = resolveOpenAction(file, openActions(usePeerActionsStore.getState()))
    return opener !== null && runPeerAction(opener, file, db)
}

/**
 * Opens a file in the app of another package, or else in the preview. The preview waits for no package: one whose entry
 * comes after it takes the file over.
 */
export function openFile(item: ActionItem, db: Db | null) {
    const file = actionFileOf(item)
    if (!file) return
    if (db && runOpener(file, db)) return
    useDriveUIStore.getState().openPreview(file.id)
    if (!db || arePeersLoaded()) return
    void loadPeerActions().then(() => {
        const { previewId, closePreview } = useDriveUIStore.getState()
        if (previewId === file.id && runOpener(file, db)) closePreview()
    })
}
