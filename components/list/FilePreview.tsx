import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import type { DriveItem } from '../../hooks/use-items'
import { usePreview } from '../../hooks/use-preview'
import { PeerAccess } from './PeerAccess'

export function FilePreview({ items }: { items: readonly DriveItem[] }) {
    const preview = usePreview(items)
    return (
        <>
            <PeerAccess />
            <PreviewModal
                isVisible={preview.source !== null}
                source={preview.source}
                onClose={preview.close}
                onNext={preview.next}
                onPrevious={preview.previous}
            />
        </>
    )
}
