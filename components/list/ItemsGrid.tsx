import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useRef } from 'react'
import { Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useFirstShown } from '../../hooks/use-first-shown'
import { type GridRow, useGrid } from '../../hooks/use-grid'
import { GridCard } from './GridCard'
import { ListArea } from './ListArea'

const CARD_MIN_DESKTOP = 200
const CARD_MIN_PHONE = 150

export function ItemsGrid({ page }: { page: DrivePage }) {
    const isPhone = useBreakpoint() === 'mobile'
    const grid = useGrid(page.items, isPhone ? CARD_MIN_PHONE : CARD_MIN_DESKTOP)
    const onViewableItemsChanged = useFirstShown(page.marks.show)
    const listRef = useRef<FlashListRef<GridRow>>(null)
    return (
        <View className="min-h-0 flex-1" onLayout={grid.onLayout}>
            <ListArea page={page} listRef={listRef}>
                <FlashList<GridRow>
                    ref={listRef}
                    data={grid.rows}
                    numColumns={grid.columns}
                    extraData={page.marks}
                    keyExtractor={row => (row.kind === 'section' ? row.title : row.item.id)}
                    getItemType={row => row.kind}
                    overrideItemLayout={(layout, row) => {
                        if (row.kind === 'section') layout.span = grid.columns
                    }}
                    onViewableItemsChanged={onViewableItemsChanged}
                    contentContainerStyle={{ paddingHorizontal: 10 }}
                    renderItem={({ item: row }) => <GridCell row={row} page={page} />}
                />
            </ListArea>
        </View>
    )
}

function GridCell({ row, page }: { row: GridRow; page: DrivePage }) {
    if (row.kind === 'section') {
        return (
            <Text
                accessibilityRole="header"
                className="px-1.5 py-2 text-xs font-semibold text-muted-foreground"
            >
                {row.title}
            </Text>
        )
    }
    return (
        <View className="px-1.5 pb-3">
            <GridCard key={row.item.id} item={row.item} page={page} />
        </View>
    )
}
