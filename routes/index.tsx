import { SectionPage } from '../components/list/SectionPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DrivePage() {
    return <SectionPage section="files" folder={null} />
}
