import { EmptyState } from '@tinycld/core/client/components/EmptyState'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { ItemsGrid } from './ItemsGrid'
import { ItemsList } from './ItemsList'

export function ItemsBody({ page }: { page: DrivePage }) {
    if (page.isError) return <EmptyState message="Your files did not load." />
    if (page.isLoading && page.items.length === 0) {
        return <LoadingState message={page.isSearching ? 'Searching…' : undefined} />
    }
    // Also above an empty list: it can say that a part of the list did not load
    return (
        <View className="min-h-0 flex-1">
            <Notice text={page.notice} />
            <Items page={page} />
        </View>
    )
}

function Notice({ text }: { text: string | null }) {
    if (text === null) return null
    return <Text className="px-4 py-2 text-sm text-muted-foreground">{text}</Text>
}

function Items({ page }: { page: DrivePage }) {
    if (page.items.length === 0) return <EmptyState message={page.emptyText} />
    if (page.view.mode === 'grid') return <ItemsGrid page={page} />
    return <ItemsList page={page} />
}
