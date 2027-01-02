import { useIsFocused } from 'one'
import { useCallback, useState } from 'react'
import { Platform, Text, View, type ViewInstance, type ViewStyle } from 'react-native'
import { ItemThumb } from '../list/ItemThumb'
import { type Drag, useDragStore } from './drag-store'

// A device has no `fixed`, so the layer takes its own place in the window from the place of the pointer
const FIXED = { position: 'fixed' } as unknown as ViewStyle

/** The copy of the row or the card that follows the pointer. */
export function DragLayer() {
    const drag = useDragStore(s => s.drag)
    // A page stays mounted behind another one
    const isInFront = useIsFocused()
    const [origin, setOrigin] = useState({ x: 0, y: 0 })
    const ref = useCallback((view: ViewInstance | null) => {
        if (Platform.OS !== 'web') view?.measureInWindow((x, y) => setOrigin({ x, y }))
    }, [])
    return (
        <View
            ref={ref}
            pointerEvents="none"
            className="absolute inset-x-0 top-0"
            style={{ zIndex: 50 }}
        >
            <Preview drag={isInFront ? drag : null} origin={origin} />
        </View>
    )
}

function Preview({ drag, origin }: { drag: Drag | null; origin: { x: number; y: number } }) {
    if (!drag) return null
    const isGrid = drag.view === 'grid'
    const place: ViewStyle = {
        position: 'absolute',
        left: drag.x - drag.grabX - origin.x,
        top: drag.y - drag.grabY - origin.y,
        width: drag.width,
        height: drag.height,
    }
    return (
        <View
            testID="drive-drag-preview"
            className={`items-center gap-2 rounded-lg border border-primary bg-background opacity-90 ${isGrid ? 'flex-col p-2' : 'flex-row px-3'}`}
            style={[place, Platform.OS === 'web' && FIXED]}
        >
            <View className={isGrid ? 'flex-1 justify-center' : ''}>
                <ItemThumb item={drag.source} size={isGrid ? 80 : 28} />
            </View>
            <Text numberOfLines={1} className="shrink text-[13px] font-medium text-foreground">
                {drag.source.name}
            </Text>
            <Count count={drag.items.length} />
        </View>
    )
}

function Count({ count }: { count: number }) {
    if (count < 2) return null
    return (
        <View className="rounded-full bg-primary px-2">
            <Text className="text-xs text-primary-foreground">{count}</Text>
        </View>
    )
}
