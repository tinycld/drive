import { SectionPage } from '../components/list/SectionPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function StarredPage() {
    return <SectionPage section="starred" folder={null} />
}
