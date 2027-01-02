import { useQuery } from '@tanstack/react-query'
import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { useEffect } from 'react'
import type { SharedDownloads } from '../../hooks/use-shared-downloads'
import type { SharedList } from '../../hooks/use-shared-folder'
import type { SharedItem } from '../../lib/share-api'
import { sharePageHref } from '../../lib/share-routing'
import { PreviewProblem } from './PreviewProblem'

const NO_ANSWER = 'The server could not answer. Try again in a moment.'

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
    if (!file) return null
    if (!item) return <NotInPages list={list} onClose={close} />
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

/** The file of the address is not in the pages that are there: the next ones are asked for, until none is left. */
function NotInPages({ list, onClose }: { list: SharedList; onClose: () => void }) {
    const { hasMore, isLoadingMore, isOfAnotherFolder, loadMore, error } = list
    // An effect: the address names a file, and no press asks for its page
    useEffect(() => {
        if (hasMore && !isLoadingMore && !error) loadMore()
    }, [hasMore, isLoadingMore, error, loadMore])
    if (isOfAnotherFolder || (hasMore && !error)) return null
    const text = error
        ? errorToString(error, NO_ANSWER)
        : 'This file is not in the folder any more.'
    return (
        <PreviewProblem
            title="File"
            text={text}
            onClose={onClose}
            onRetry={error ? loadMore : undefined}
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
    const address = useQuery({
        queryKey: ['drive.share.address', token, item.id, item.updated],
        queryFn: () => downloads.open(item.id),
        // The address has a ticket that ends: each opening asks for a new one
        gcTime: 0,
        networkMode: 'always',
        retry: false,
    })
    // With no address there is no viewer: it would load the page itself and show that as the file
    if (address.data === undefined) {
        if (address.error === null) return null
        return (
            <PreviewProblem
                title={item.name}
                text={errorToString(address.error, NO_ANSWER)}
                onClose={onClose}
                onRetry={() => void address.refetch()}
            />
        )
    }
    const source = {
        fileId: `share ${item.id} ${item.updated ?? ''}`,
        displayName: item.name,
        mimeType: item.mimeType,
        size: item.size,
        url: address.data,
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
