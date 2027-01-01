import { SectionPage } from '../components/list/SectionPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function TrashPage() {
    return <SectionPage section="trash" folder={null} />
}
