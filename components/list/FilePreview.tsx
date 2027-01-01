import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import type { DriveItem } from '../../hooks/use-items'
import { usePreview } from '../../hooks/use-preview'

export function FilePreview({ items }: { items: readonly DriveItem[] }) {
    const preview = usePreview(items)
    return (
        <PreviewModal
            isVisible={preview.source !== null}
            source={preview.source}
            onClose={preview.close}
            onNext={preview.next}
            onPrevious={preview.previous}
        />
    )
}
