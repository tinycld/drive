import { useQuery } from '@tanstack/react-query'
import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import type { SharedDownloads } from '../../hooks/use-shared-downloads'
import type { SharedList } from '../../hooks/use-shared-folder'
import type { SharedItem } from '../../lib/share-api'
import { sharePageHref } from '../../lib/share-routing'

interface PreviewProps {
    token: string
    asked: string
    /** The file of the address, or empty. */
    file: string
    list: SharedList
    downloads: SharedDownloads
}

export function SharedPreview({ token, asked, file, list, downloads }: PreviewProps) {
    const files = list.items.filter(item => !item.isFolder)
    const at = files.findIndex(item => item.id === file)
    const item = files[at]
    const close = useNavigateBack(() => sharePageHref(token, { folder: asked }))
    // One entry of the history for the preview, so that a back closes it
    const stepTo = (next?: SharedItem) =>
        next &&
        (() =>
            openPage(sharePageHref(token, { folder: asked, file: next.id }), {
                action: 'replace',
            }))
    if (!item) return null
    return (
        <OneFile
            key={item.id}
            token={token}
            item={item}
            downloads={downloads}
            onClose={close}
            onPrevious={stepTo(files[at - 1])}
            onNext={stepTo(files[at + 1])}
        />
    )
}

interface OneFileProps {
    token: string
    item: SharedItem
    downloads: SharedDownloads
    onClose: () => void
    onPrevious?: () => void
    onNext?: () => void
}

function OneFile({ token, item, downloads, onClose, onPrevious, onNext }: OneFileProps) {
    const { data: url } = useQuery({
        queryKey: ['drive.share.address', token, item.id, item.updated],
        queryFn: () => downloads.renew(item.id),
        // The address has a ticket that ends: each opening asks for a new one
        gcTime: 0,
        networkMode: 'always',
        retry: false,
    })
    // With no address, the viewer shows its failure with "Try again"
    const source =
        url === undefined
            ? null
            : {
                  fileId: `share ${item.id} ${item.updated ?? ''}`,
                  displayName: item.name,
                  mimeType: item.mimeType,
                  size: item.size,
                  url: url ?? '',
                  renewUrl: () => downloads.renew(item.id),
              }
    return (
        <PreviewModal
            isVisible
            source={source}
            onClose={onClose}
            onPrevious={onPrevious}
            onNext={onNext}
            onDownload={() => downloads.downloadFile(item)}
        />
    )
}
