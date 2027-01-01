import { selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ArrowLeft } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { HistoryScreenState } from '../../hooks/use-history-screen'
import type { CompareMode } from '../../lib/compare-mode'
import { VersionActions } from './VersionList'

const MODES: { mode: CompareMode; label: string }[] = [
    { mode: 'none', label: 'Version' },
    { mode: 'previous', label: 'vs. previous' },
    { mode: 'current', label: 'vs. current' },
]

export function HistoryToolbar({ screen }: { screen: HistoryScreenState }) {
    const color = useThemeColor('foreground')
    return (
        <View className="flex-row flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={screen.back}
                className="p-1"
            >
                <ArrowLeft size={20} color={color} />
            </Pressable>
            <Text
                role="heading"
                numberOfLines={1}
                className="min-w-0 flex-1 text-base font-semibold text-foreground"
            >
                {screen.name}
            </Text>
            <PhoneActions screen={screen} />
            <Modes screen={screen} />
        </View>
    )
}

// A phone shows no list beside the open version, so the actions of the version are here
function PhoneActions({ screen }: { screen: HistoryScreenState }) {
    const { selected } = screen
    if (!screen.isPhone || !screen.isPreviewVisible || !selected) return null
    return <VersionActions version={selected} screen={screen} />
}

function Modes({ screen }: { screen: HistoryScreenState }) {
    if (!screen.isPreviewVisible) return null
    const choices = MODES.map(({ mode, label }) => (
        <Button
            key={mode}
            size="sm"
            variant={screen.mode === mode && !screen.baseId ? 'default' : 'outline'}
            {...selectedA11y(screen.mode === mode && !screen.baseId)}
            onPress={() => screen.setMode(mode)}
        >
            <ButtonText>{label}</ButtonText>
        </Button>
    ))
    return <View className="flex-row gap-1">{choices}</View>
}
