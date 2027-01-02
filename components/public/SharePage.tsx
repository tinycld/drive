// The page of one link. It asks what the link opens, and then it is the page of a folder or of a file

import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { useShareSession } from '@tinycld/core/client/lib/share-session'
import type { LinkVisitor } from '../../hooks/use-link-visitor'
import { useShareDocument } from '../../hooks/use-share-document'
import { SHARE_API, type SharedDocument, type ShareRequest } from '../../lib/share-api'
import { SharedEmptyFile } from './SharedEmptyFile'
import { SharedFile } from './SharedFile'
import { SharedFolder } from './SharedFolder'
import { ShareLoading, ShareRefusal } from './ShareMessage'

export function SharePage({ token, link }: { token: string; link: LinkVisitor }) {
    const { request } = useShareSession({ address: `${SHARE_API}/open`, token })
    const { data, error, refetch } = useShareDocument(token, request)
    const retry = () => void refetch()
    // A folder whose link is gone must not stay. The page of a file takes its own file away
    const isGone = data?.isFolder && error instanceof PublicShareError
    if (error !== null && (data === undefined || isGone)) {
        return <ShareRefusal error={error} onRetry={retry} />
    }
    if (data === undefined) return <ShareLoading />
    return <Shared token={token} request={request} document={data} link={link} />
}

interface SharedProps {
    token: string
    request: ShareRequest
    document: SharedDocument
    link: LinkVisitor
}

// A link of a folder is a viewer link, so only the page of a file has a sign-in
function Shared({ token, request, document, link }: SharedProps) {
    if (document.isFolder) {
        return <SharedFolder token={token} request={request} document={document} />
    }
    if (document.hasNoContent) return <SharedEmptyFile document={document} />
    return <SharedFile token={token} request={request} first={document} link={link} />
}
