import { useUrlStateSync } from '@tinycld/core/client/lib/use-url-state-sync'
import { useParams } from 'one'
import { useDriveUIStore } from '../stores/drive-ui-store'

const readPreview = () => useDriveUIStore.getState().previewId

function writePreview(id: string | null) {
    const store = useDriveUIStore.getState()
    if (id) store.openPreview(id)
    else store.closePreview()
}

// A page behind another one must not change the address of that one
const leaveAddress = () => {}

/** Keeps the preview and the address `?file=…&preview=1` in step, so a link and a reload open the same file. */
export function usePreviewSync() {
    const { file = '', preview = '' } = useParams<{ file?: string; preview?: string }>()
    useUrlStateSync<string | null>({
        isReady: true,
        urlValue: preview === '1' && file ? file : null,
        params: { file, preview },
        format: id => ({ file: id ?? undefined, preview: id ? '1' : undefined }),
        read: readPreview,
        write: writePreview,
        subscribe: useDriveUIStore.subscribe,
        onChangeWhileBlurred: leaveAddress,
    })
}
