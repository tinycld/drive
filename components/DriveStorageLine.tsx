import { Text, View } from 'react-native'
import { useStorage } from '../hooks/use-storage'
import { storageText } from '../lib/storage-text'

export function DriveStorageLine() {
    const { used, limit } = useStorage()
    if (used === undefined) return null
    return (
        <View className="gap-1.5 px-3 py-2">
            <StorageBar used={used} limit={limit} />
            <Text testID="drive-storage" className="text-[11px] text-muted-foreground">
                {storageText(used, limit)}
            </Text>
        </View>
    )
}

function StorageBar({ used, limit }: { used: number; limit: number | null }) {
    if (!limit) return null
    const width = `${Math.min(100, (used / limit) * 100)}%` as const
    return (
        <View className="h-1 overflow-hidden rounded-sm bg-muted-foreground/10">
            <View className="h-full rounded-sm bg-primary" style={{ width }} />
        </View>
    )
}
