import { usePackage } from '@ferrobase/client/react'
import type { FilePreviewSource } from '@tinycld/core/client/file-viewer/types'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useIsFocused } from 'one'
import { useEffect } from 'react'
import schema from '../schema'
import { useDriveUIStore } from '../stores/drive-ui-store'
import type { DriveItem } from './use-items'
import { usePreviewSync } from './use-preview-sync'

/** The file in the preview of a page. The arrows go through the files of the list of the page. */
export function usePreview(items: readonly DriveItem[]) {
    usePreviewSync()
    const id = useDriveUIStore(s => s.previewId)
    const open = useDriveUIStore(s => s.openPreview)
    const close = useDriveUIStore(s => s.closePreview)
    const collection = usePackage('drive').collection(schema.items)
    // By its own query: a link can name a file that the list of this page does not have
    const { record, isLoading } = useRecord(collection, id)
    // Only the page in front shows it: on a device the pages below stay mounted
    const isInFront = useIsFocused()

    const isGone = Boolean(id) && !isLoading && !record?.file
    // No row: the file does not exist, or the person cannot read it. A folder has a row and no preview
    const isUnknown = isGone && !record
    useEffect(() => {
        if (!isGone) return
        if (isUnknown) {
            useToastStore
                .getState()
                .addToast({ title: 'This file does not exist.', variant: 'error', duration: 8000 })
        }
        close()
    }, [isGone, isUnknown, close])

    const source: FilePreviewSource | null = record?.file
        ? {
              fileId: record.file,
              displayName: record.name,
              mimeType: record.mime_type ?? '',
              size: record.size ?? 0,
              record: { collection: 'drive/items', id: record.id },
          }
        : null
    const files = items.filter(item => !item.isFolder && item.file)
    const at = files.findIndex(item => item.id === id)
    const stepTo = (next: DriveItem | undefined) => (next ? () => open(next.id) : undefined)

    return {
        source: isInFront ? source : null,
        close,
        previous: at > 0 ? stepTo(files[at - 1]) : undefined,
        next: at >= 0 ? stepTo(files[at + 1]) : undefined,
    }
}
