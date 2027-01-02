// Public: the history of the versions of one file, for the page of another package

import { HistoryScreen } from '../components/versions/HistoryScreen'

export function VersionHistory({ itemId }: { itemId: string }) {
    return <HistoryScreen itemId={itemId} />
}
