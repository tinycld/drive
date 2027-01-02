import { useParams } from 'one'
import { HistoryScreen } from '../../components/versions/HistoryScreen'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function HistoryPage() {
    const { id } = useParams<{ id: string }>()
    if (!id) return null
    return <HistoryScreen key={id} itemId={id} />
}
