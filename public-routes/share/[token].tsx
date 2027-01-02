import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { type Href, useParams } from 'one'
import { SharePage } from '../../components/public/SharePage'
import { useLinkVisitor } from '../../hooks/use-link-visitor'
import { memberMove } from '../../lib/share-routing'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

/**
 * The page of a link: no sign-in, no frame and no records of a user are around it. A member with an own right goes to the
 * app. The page does not open the link before it knows who the visitor is.
 */
export default function ShareLinkPage() {
    const { token = '', folder = '' } = useParams<{ token: string; folder?: string }>()
    const { pathname } = useUrl()
    const link = useLinkVisitor(token)
    const { visitor } = link
    const href = visitor.kind === 'member' ? visitor.href : null
    const { from, to } = memberMove(token, { folder, pathname, href })
    useLandingRedirect(from, to as Href | null)
    if (visitor.kind === 'loading' || to !== null) return <LoadingState />
    // Another link is another page: nothing of the first one stays
    return <SharePage key={token} token={token} link={link} />
}
