import { useParams } from 'one'
import { SectionPage } from '../../components/list/SectionPage'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function FolderPage() {
    const { id } = useParams<{ id: string }>()
    return <SectionPage section="files" folder={id ?? null} />
}
