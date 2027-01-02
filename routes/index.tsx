import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { appHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'
import { SectionPage } from '../components/list/SectionPage'
import { useDriveLevel } from '../hooks/use-drive-rights'
import { useHasOwnFiles } from '../hooks/use-has-own-files'
import { sectionHref } from '../lib/drive-hrefs'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DrivePage() {
    // A guest has nothing in My Files, but for one who was a member
    const { isGuest } = useDriveLevel()
    const { hasOwnFiles, isReady } = useHasOwnFiles(isGuest)
    const isSentOn = isReady && isGuest && !hasOwnFiles
    useLandingRedirect(String(appHref('drive')), isSentOn ? (sectionHref('shared') as Href) : null)
    if (!isReady || isSentOn) return null
    return <SectionPage section="files" folder={null} />
}
