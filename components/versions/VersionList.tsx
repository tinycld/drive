import { FlashList } from '@shopify/flash-list'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Download, GitCompareArrows, Pencil, RotateCcw } from 'lucide-react-native'
import { type GestureResponderEvent, Pressable, Text, View } from 'react-native'
import type { HistoryScreenState } from '../../hooks/use-history-screen'
import type { VersionRow } from '../../hooks/use-version-history'
import { editorsOf } from '../../lib/changed-by'
import { groupByDay } from '../../lib/version-groups'
import { EditorNames } from './EditorNames'

type Line = { kind: 'day'; label: string } | { kind: 'version'; version: VersionRow }

const TAGS = { auto: 'Auto', user: 'Saved', upload: 'Upload' }

const linesOf = (versions: readonly VersionRow[]) =>
    groupByDay(versions, new Date()).flatMap<Line>(group => [
        { kind: 'day', label: group.label },
        ...group.versions.map(version => ({ kind: 'version' as const, version })),
    ])

const timeOf = (version: VersionRow) =>
    new Date(version.created_at).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
    })

export function VersionList({ screen }: { screen: HistoryScreenState }) {
    const isPhone = useBreakpoint() === 'mobile'
    if (!screen.isListVisible) return null
    const { history } = screen
    return (
        <View className={isPhone ? 'flex-1' : 'w-80 border-l border-border'}>
            <Status screen={screen} />
            <FlashList<Line>
                data={linesOf(history.versions)}
                extraData={[screen.selected?.id, screen.baseId, screen.canWrite]}
                keyExtractor={line => (line.kind === 'day' ? line.label : line.version.id)}
                getItemType={line => line.kind}
                renderItem={({ item: line }) => <ListLine line={line} screen={screen} />}
            />
        </View>
    )
}

function statusOf({ history, isPhone, baseName }: HistoryScreenState) {
    if (isPhone && baseName) return `Tap a version to compare it with ${baseName}.`
    if (history.isError) return 'The versions did not load.'
    if (history.isCut) return 'Only the newest versions are shown.'
    if (history.isReady && history.versions.length === 0) return 'This file has no versions.'
    return null
}

function Status({ screen }: { screen: HistoryScreenState }) {
    const text = statusOf(screen)
    if (!text) return null
    return <Text className="p-3 text-center text-sm text-muted-foreground">{text}</Text>
}

function ListLine({ line, screen }: { line: Line; screen: HistoryScreenState }) {
    if (line.kind === 'day') {
        return (
            <Text role="heading" className="px-3 py-2 text-xs font-semibold text-muted-foreground">
                {line.label}
            </Text>
        )
    }
    return <VersionLine key={line.version.id} version={line.version} screen={screen} />
}

// ⌘-click and Ctrl-click pick the version that the selected one is compared with, as a long press does
function isSecondPick(event: GestureResponderEvent) {
    const keys = event.nativeEvent as unknown as { metaKey?: boolean; ctrlKey?: boolean }
    return Boolean(keys.metaKey || keys.ctrlKey)
}

function VersionLine({ version, screen }: { version: VersionRow; screen: HistoryScreenState }) {
    const isSelected = !screen.isPhone && screen.selected?.id === version.id
    const pick = (event: GestureResponderEvent) => {
        if (isSecondPick(event)) screen.pickBase(version.id)
        else screen.select(version.id)
    }
    return (
        <View
            testID="drive-version"
            className={`border-b border-border px-3 py-2 ${isSelected ? 'bg-accent' : ''}`}
        >
            <Pressable
                accessibilityRole="button"
                {...selectedA11y(isSelected)}
                onPress={pick}
                onLongPress={() => screen.pickBase(version.id)}
            >
                <Text numberOfLines={1} className="text-sm font-medium text-foreground">
                    {version.label || timeOf(version)}
                </Text>
                <EditorNames editors={editorsOf(version)} />
                <Text className="text-xs text-muted-foreground">
                    {TAGS[version.source]}
                    {screen.baseId === version.id ? ' · Compared' : ''}
                </Text>
            </Pressable>
            <LineActions version={version} screen={screen} isVisible={isSelected} />
        </View>
    )
}

interface LineActionsProps {
    version: VersionRow
    screen: HistoryScreenState
    isVisible: boolean
}

// A phone has these in the toolbar of the open version
function LineActions({ version, screen, isVisible }: LineActionsProps) {
    if (!isVisible) return null
    return (
        <View className="flex-row gap-1 pt-1">
            <VersionActions version={version} screen={screen} />
        </View>
    )
}

export function VersionActions({
    version,
    screen,
}: {
    version: VersionRow
    screen: HistoryScreenState
}) {
    const color = useThemeColor('muted-foreground')
    const actions = [
        // A wide window has ⌘-click. A finger and a screen reader need a control
        {
            label: 'Compare with…',
            icon: GitCompareArrows,
            run: () => screen.pickBase(version.id),
            isVisible: screen.isPhone && screen.history.versions.length > 1,
        },
        {
            label: 'Rename version',
            icon: Pencil,
            run: () => screen.ask('rename'),
            isVisible: screen.canWrite,
        },
        {
            label: 'Download version',
            icon: Download,
            run: () => screen.download(version),
            isVisible: true,
        },
        {
            label: 'Restore version',
            icon: RotateCcw,
            run: () => screen.ask('restore'),
            isVisible: screen.canWrite,
        },
    ]
    return actions
        .filter(action => action.isVisible)
        .map(({ label, icon: Icon, run }) => (
            <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={run}
                className="p-2"
            >
                <Icon size={16} color={color} />
            </Pressable>
        ))
}
