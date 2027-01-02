import { downloadFile, downloadFromUrl } from '@tinycld/core/client/file-viewer/download'
import type { Db } from '@tinycld/core/client/lib/data'
import { refusalOf } from '@tinycld/core/client/lib/server-fetch'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { Platform } from 'react-native'
import type { ActionItem } from './action-item'

/** The address of the zip of a folder. It is good one time, for a short time. */
async function zipAddress(db: Db, folder: string) {
    const response = await db.fetch('/api/drive/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item: folder }),
    })
    if (!response.ok) {
        const refusal = await refusalOf(response, 'The folder could not be downloaded.')
        // The text of the server, such as "This folder is too large to download at once."
        throw new UserError(refusal.message)
    }
    const { url } = (await response.json()) as { url: string }
    // The app of a device needs the full address
    return Platform.OS === 'web' ? url : `${db.url}${url}`
}

/** A download on web, the share sheet on native. Core shows a failure. */
export function downloadItem(db: Db, item: ActionItem) {
    if (item.isFolder) {
        return downloadFromUrl(() => zipAddress(db, item.id), `${item.name}.zip`, 'application/zip')
    }
    if (!item.file) return Promise.resolve()
    return downloadFile({
        fileId: item.file,
        displayName: item.name,
        mimeType: item.mimeType ?? '',
        size: item.size,
    })
}
