import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import type { DriveItem } from '../../hooks/use-items'
import { usePeerOpener } from '../../hooks/use-peer-actions'
import { usePreview } from '../../hooks/use-preview'
import { PeerAccess } from './PeerAccess'

export function FilePreview({ items }: { items: readonly DriveItem[] }) {
    const preview = usePreview(items)
    const actions = usePeerOpener(preview.file)
    return (
        <>
            <PeerAccess />
            <PreviewModal
                isVisible={preview.source !== null}
                source={preview.source}
                actions={actions}
                onClose={preview.close}
                onNext={preview.next}
                onPrevious={preview.previous}
            />
        </>
    )
}
