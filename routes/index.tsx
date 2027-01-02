import { type Href, Redirect } from 'one'
import { SectionPage } from '../components/list/SectionPage'
import { useDriveLevel } from '../hooks/use-drive-rights'
import { useHasOwnFiles } from '../hooks/use-has-own-files'
import { sectionHref } from '../lib/drive-hrefs'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DrivePage() {
    // A guest has nothing in My Files, but for one who was a member
    const { isGuest } = useDriveLevel()
    const { hasOwnFiles, isReady } = useHasOwnFiles(isGuest)
    if (!isReady) return null
    if (isGuest && !hasOwnFiles) return <Redirect href={sectionHref('shared') as Href} />
    return <SectionPage section="files" folder={null} />
}
