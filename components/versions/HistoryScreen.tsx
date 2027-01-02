import { View } from 'react-native'
import { useHistoryScreen } from '../../hooks/use-history-screen'
import { CompareLine } from './CompareLine'
import { GoneFile } from './GoneFile'
import { HistoryToolbar } from './HistoryToolbar'
import { VersionDialogs } from './VersionDialogs'
import { VersionList } from './VersionList'
import { VersionPreview } from './VersionPreview'

/** The versions of one file, with the preview of the selected one. */
export function HistoryScreen({ itemId }: { itemId: string }) {
    const screen = useHistoryScreen(itemId)
    if (screen.isGone || screen.isLoadError) {
        return (
            <GoneFile isError={screen.isLoadError} onRetry={screen.retry} onBack={screen.toDrive} />
        )
    }
    return (
        <View className="flex-1 bg-background">
            <HistoryToolbar screen={screen} />
            <CompareLine screen={screen} />
            <View className="min-h-0 flex-1 flex-row">
                <VersionPreview screen={screen} />
                <VersionList screen={screen} />
            </View>
            <VersionDialogs screen={screen} />
        </View>
    )
}
