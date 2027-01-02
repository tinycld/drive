import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useCallback, useRef } from 'react'
import { Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useFirstShown } from '../../hooks/use-first-shown'
import { type GridRow, useGrid } from '../../hooks/use-grid'
import { marksOf, type RowList, useMarkSets, useRowList } from '../../hooks/use-row-list'
import { useHeldRowId, useIsListHeld } from '../dnd/drag-store'
import { itemTypeOf } from '../dnd/held-type'
import { GridCard } from './GridCard'
import { ListArea } from './ListArea'

const CARD_MIN_DESKTOP = 200
const CARD_MIN_PHONE = 150

export function ItemsGrid({ page }: { page: DrivePage }) {
    const isPhone = useBreakpoint() === 'mobile'
    const grid = useGrid(page.items, isPhone ? CARD_MIN_PHONE : CARD_MIN_DESKTOP)
    const onViewableItemsChanged = useFirstShown(page.marks.show)
    const listRef = useRef<FlashListRef<GridRow>>(null)
    const list = useRowList(page)
    const marks = useMarkSets(page)
    const isHeld = useIsListHeld()
    const heldId = useHeldRowId()
    // A cell of the grid draws again only when this function is new: see the list
    const renderItem = useCallback(
        ({ item: row }: { item: GridRow }) => <GridCell row={row} marks={marks} list={list} />,
        [marks, list]
    )
    return (
        <View className="min-h-0 flex-1" onLayout={grid.onLayout}>
            <ListArea page={page} listRef={listRef}>
                <FlashList<GridRow>
                    ref={listRef}
                    scrollEnabled={!isHeld}
                    data={grid.rows}
                    numColumns={grid.columns}
                    extraData={renderItem}
                    keyExtractor={row => (row.kind === 'section' ? row.title : row.item.id)}
                    getItemType={row =>
                        row.kind === 'card' ? itemTypeOf(row.kind, row.item.id, heldId) : row.kind
                    }
                    overrideItemLayout={(layout, row) => {
                        if (row.kind === 'section') layout.span = grid.columns
                    }}
                    onViewableItemsChanged={onViewableItemsChanged}
                    contentContainerStyle={{ paddingHorizontal: 10 }}
                    renderItem={renderItem}
                />
            </ListArea>
        </View>
    )
}

interface CellProps {
    row: GridRow
    list: RowList
    marks: ReturnType<typeof useMarkSets>
}

function GridCell({ row, list, marks }: CellProps) {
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
            <GridCard
                key={row.item.id}
                item={row.item}
                list={list}
                {...marksOf(marks, row.item.id)}
            />
        </View>
    )
}
