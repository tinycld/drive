import type { FilePreviewSource } from '@tinycld/core/client/file-viewer/types'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { useIsFocused } from 'one'
import { useEffect, useRef } from 'react'
import type { DriveActionFile } from '../client/item-actions'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { useItemRecord } from './use-item-record'
import type { DriveItem } from './use-items'
import { usePreviewSync } from './use-preview-sync'

/** The file in the preview of a page. The arrows go through the files of the list of the page. */
export function usePreview(items: readonly DriveItem[]) {
    usePreviewSync()
    const id = useDriveUIStore(s => s.previewId)
    const open = useDriveUIStore(s => s.openPreview)
    const close = useDriveUIStore(s => s.closePreview)
    // By its own query: a link can name a file that the list of this page does not have
    const { record, isGone, isError, retry } = useItemRecord(id)
    // Only the page in front shows it: on a device the pages below stay mounted
    const isInFront = useIsFocused()

    // A folder, and an item with no content, has a row and no preview
    const isEmpty = Boolean(record) && !record?.file
    useEffect(() => {
        if (!isGone && !isEmpty) return
        if (isGone) {
            useToastStore
                .getState()
                .addToast({ title: 'This file does not exist.', variant: 'error', duration: 8000 })
        }
        close()
    }, [isGone, isEmpty, close])

    // The address stays, so the preview opens when the read works
    const retryRef = useRef(retry)
    retryRef.current = retry
    useEffect(() => {
        if (!isError) return
        useToastStore.getState().addToast({
            title: 'This file did not load.',
            action: { label: 'Try again', onPress: () => retryRef.current() },
            variant: 'error',
            duration: 8000,
        })
    }, [isError])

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

    const file: DriveActionFile | null = record?.file
        ? {
              id: record.id,
              name: record.name,
              mimeType: record.mime_type ?? '',
              size: record.size ?? 0,
              parent: record.parent || null,
              file: record.file,
          }
        : null

    return {
        source: isInFront ? source : null,
        file,
        close,
        previous: at > 0 ? stepTo(files[at - 1]) : undefined,
        next: at >= 0 ? stepTo(files[at + 1]) : undefined,
    }
}
