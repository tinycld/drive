import { SectionPage } from '../components/list/SectionPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function SharedPage() {
    return <SectionPage section="shared" folder={null} />
}
