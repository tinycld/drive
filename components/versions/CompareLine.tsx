import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'
import type { HistoryScreenState } from '../../hooks/use-history-screen'
import { changedBy } from '../../lib/changed-by'
import { EditorNames } from './EditorNames'

/** What the preview compares with, and who changed what it shows. */
export function CompareLine({ screen }: { screen: HistoryScreenState }) {
    const people = changedBy(screen.history.versions, screen.plan)
    const base = screen.history.versions.find(row => row.id === screen.baseId)
    if (!screen.isPreviewVisible || (people.length === 0 && !base)) return null
    return (
        <View className="flex-row flex-wrap items-center gap-2 border-b border-border px-3 py-1">
            <ComparedWith name={base && (base.label || `Version ${base.number}`)} screen={screen} />
            <ChangedBy isVisible={people.length > 0}>
                <EditorNames editors={people} />
            </ChangedBy>
        </View>
    )
}

function ComparedWith({ name, screen }: { name?: string; screen: HistoryScreenState }) {
    if (!name) return null
    return (
        <>
            <Text className="text-xs text-foreground">Compared with {name}</Text>
            <Button size="sm" variant="ghost" onPress={() => screen.setMode('none')}>
                <ButtonText>Clear</ButtonText>
            </Button>
        </>
    )
}

function ChangedBy({ isVisible, children }: { isVisible: boolean; children: React.ReactNode }) {
    if (!isVisible) return null
    return (
        <View testID="drive-changed-by" className="flex-row flex-wrap gap-1">
            <Text className="text-xs text-muted-foreground">Changed by</Text>
            {children}
        </View>
    )
}
