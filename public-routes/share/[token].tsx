import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { useShareVisitor } from '@tinycld/core/client/lib/share-visitor'
import { type Href, useParams } from 'one'
import { SharePage } from '../../components/public/SharePage'
import { askVisitor } from '../../lib/ask-visitor'
import { sharePageHref } from '../../lib/share-routing'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

/**
 * The page of a link: no sign-in, no frame and no records of a user are around it. A member with an own right goes to the
 * app. The page does not open the link before it knows who the visitor is.
 */
export default function ShareLinkPage() {
    const { token = '' } = useParams<{ token: string }>()
    const visitor = useShareVisitor(() => askVisitor(token), token)
    const target = visitor.kind === 'member' ? (visitor.href as Href | null) : null
    useLandingRedirect(sharePageHref(token) as string, target)
    if (visitor.kind === 'loading' || target !== null) return <LoadingState />
    // Another link is another page: nothing of the first one stays
    return <SharePage key={token} token={token} />
}
