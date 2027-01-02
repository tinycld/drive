import type { DriveActionFile } from '../client/item-actions'
import type { ActionItem } from './action-item'

/** What the actions of other packages know of an item. Null for a folder, and for a file with no content. */
export function actionFileOf(item: ActionItem): DriveActionFile | null {
    const { id, name, mimeType, size, parent, file, isFolder } = item
    if (isFolder || !file) return null
    return { id, name, mimeType: mimeType ?? '', size, parent: parent || null, file }
}
