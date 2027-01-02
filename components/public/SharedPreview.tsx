import { useQuery } from '@tanstack/react-query'
import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { router } from 'one'
import { useEffect } from 'react'
import { Platform } from 'react-native'
import type { SharedDownloads } from '../../hooks/use-shared-downloads'
import type { SharedList } from '../../hooks/use-shared-folder'
import type { SharedItem } from '../../lib/share-api'
import { sharePageHref } from '../../lib/share-routing'
import { NO_ANSWER, NO_CONTENT, refusalText } from '../../lib/share-texts'
import { PreviewProblem } from './PreviewProblem'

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
    const close = useClosePreview(token, asked)
    // One entry of the history for the preview, so that a back closes it
    const stepTo = (next?: SharedItem) =>
        next &&
        (() =>
            openPage(sharePageHref(token, { folder: asked, file: next.id }), {
                action: 'replace',
            }))
    if (!file) return null
    if (!item) return <NotInPages list={list} onClose={close} />
    const steps = {
        onClose: close,
        onPrevious: stepTo(files[at - 1]),
        onNext: stepTo(files[at + 1]),
    }
    if (item.hasNoContent) return <EmptyFile item={item} {...steps} />
    return <OneFile key={item.id} token={token} item={item} downloads={downloads} {...steps} />
}

/** The viewer stays, so that a person who steps through the files goes past this one. */
function EmptyFile({ item, ...steps }: StepProps & { item: SharedItem }) {
    const source = {
        fileId: `share ${item.id}`,
        displayName: item.name,
        mimeType: item.mimeType,
        size: item.size,
    }
    return <PreviewModal isVisible source={source} notice={NO_CONTENT} {...steps} />
}

/** A browser goes back: the preview has its own entry. A device has none, so the page only drops the file. */
function useClosePreview(token: string, asked: string) {
    const back = useNavigateBack(() => sharePageHref(token, { folder: asked }))
    if (Platform.OS === 'web') return back
    return () => router.setParams({ file: '' })
}

/** The file of the address is not in the pages that are there: the next ones are asked for, until none is left. */
function NotInPages({ list, onClose }: { list: SharedList; onClose: () => void }) {
    const { hasMore, isLoadingMore, isOfAnotherFolder, loadMore, reload, error } = list
    // An effect: the address names a file, and no press asks for its page
    useEffect(() => {
        if (hasMore && !isLoadingMore && !error) loadMore()
    }, [hasMore, isLoadingMore, error, loadMore])
    if (isOfAnotherFolder || (hasMore && !error)) return null
    const text = error ? refusalText(error, NO_ANSWER) : 'This file is not in the folder any more.'
    // With no next page, "load more" asks nothing: the list is then read again
    const again = hasMore ? loadMore : reload
    return (
        <PreviewProblem
            title="File"
            text={text}
            onClose={onClose}
            onRetry={error ? again : undefined}
        />
    )
}

interface StepProps {
    onClose: () => void
    onPrevious?: () => void
    onNext?: () => void
}

interface OneFileProps extends StepProps {
    token: string
    item: SharedItem
    downloads: SharedDownloads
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
                text={refusalText(address.error, NO_ANSWER)}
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
