import {
    ResponsiveToolbar,
    type ToolbarItem,
} from '@tinycld/core/client/components/ResponsiveToolbar'
import { X } from 'lucide-react-native'
import { Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useDriveShortcuts } from '../../hooks/use-drive-shortcuts'
import { useSelection } from '../../hooks/use-selection'
import { type SelectionAction, useSelectionActions } from '../../hooks/use-selection-actions'
import { useSelectionStore } from '../../stores/selection-store'

/**
 * The actions of the selection, and the keys of the list. It is over the end of the list: a row does not move under
 * the pointer when the first click of a double click selects it.
 */
export function SelectionBar({ page }: { page: DrivePage }) {
    const selection = useSelection(page)
    const actions = useSelectionActions(page, selection)
    useDriveShortcuts({ page, selection, actions })
    return (
        <>
            <SpokenCount count={selection.items.length} />
            <Bar count={selection.items.length} actions={actions} />
        </>
    )
}

// It is there before the first selection: a screen reader says only a change of a region that it knows
function SpokenCount({ count }: { count: number }) {
    return (
        <View role="status" aria-live="polite" accessibilityLiveRegion="polite" className="sr-only">
            <Text>{count === 0 ? '' : `${count} selected`}</Text>
        </View>
    )
}

function Bar({ count, actions }: { count: number; actions: SelectionAction[] }) {
    const clear = useSelectionStore(s => s.clear)
    if (count === 0) return null
    const items: ToolbarItem[] = [
        { type: 'button', key: 'clear', icon: X, label: 'Clear selection', onPress: clear },
        {
            type: 'custom',
            key: 'count',
            element: (
                <Text testID="drive-selection-count" className="px-2 text-sm text-foreground">
                    {count} selected
                </Text>
            ),
        },
        ...actions.map(({ name, label, icon, run }) => ({
            type: 'button' as const,
            key: name,
            icon,
            label,
            onPress: run,
        })),
    ]
    return (
        <View className="absolute inset-x-0 bottom-3 items-center px-3" pointerEvents="box-none">
            <View
                testID="drive-selection-bar"
                className="w-full max-w-2xl rounded-xl border border-border bg-background"
            >
                <ResponsiveToolbar items={items} morePlacement="top-end" />
            </View>
        </View>
    )
}
