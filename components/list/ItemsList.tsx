import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { DataTableHeader } from '@tinycld/core/client/components/DataTableHeader'
import { SwipeableRowProvider } from '@tinycld/core/client/components/SwipeableRow'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useCallback, useRef, useState } from 'react'
import { type LayoutChangeEvent, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useFirstShown } from '../../hooks/use-first-shown'
import type { DriveItem } from '../../hooks/use-items'
import { marksOf, useMarkSets, useRowList } from '../../hooks/use-row-list'
import { ACTIONS_WIDTH, type ListColumns, listColumnsFor } from '../../lib/list-columns'
import type { SortField } from '../../lib/list-sort'
import { useHeldRowId, useIsListHeld } from '../dnd/drag-store'
import { itemTypeOf } from '../dnd/held-type'
import { ListArea } from './ListArea'
import { ListRowOrCard } from './ListRowOrCard'
import { columnsOf } from './table-columns'

export function ItemsList({ page }: { page: DrivePage }) {
    const isPhone = useBreakpoint() === 'mobile'
    const [width, setWidth] = useState(0)
    const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
    const columns = isPhone ? null : listColumnsFor(width)
    const onViewableItemsChanged = useFirstShown(page.marks.show)
    const listRef = useRef<FlashListRef<DriveItem>>(null)
    const list = useRowList(page)
    const marks = useMarkSets(page)
    const isHeld = useIsListHeld()
    const heldId = useHeldRowId()
    // A cell of the list draws again only when this function is new. A page renders for each live change, so the
    // function depends only on what a cell shows
    const { owner, date, size } = columns ?? {}
    const renderItem = useCallback(
        ({ item }: { item: DriveItem }) => {
            const shown = owner === undefined ? null : { owner, date: !!date, size: !!size }
            return (
                <ListRowOrCard
                    key={item.id}
                    item={item}
                    list={list}
                    {...marksOf(marks, item.id)}
                    columns={shown}
                />
            )
        },
        [list, marks, owner, date, size]
    )
    return (
        <View className="min-h-0 flex-1" onLayout={onLayout}>
            <TableHead columns={columns} page={page} />
            <ListArea page={page} listRef={listRef}>
                {/* One row at a time shows its swipe actions */}
                <SwipeableRowProvider>
                    <FlashList
                        ref={listRef}
                        scrollEnabled={!isHeld}
                        // A new order of the same rows does not always move the recycled rows
                        key={`${page.view.sort.field}:${page.view.sort.direction}`}
                        data={page.items}
                        extraData={renderItem}
                        keyExtractor={item => item.id}
                        getItemType={item => itemTypeOf('row', item.id, heldId)}
                        onViewableItemsChanged={onViewableItemsChanged}
                        contentContainerStyle={{ paddingHorizontal: columns ? 16 : 0 }}
                        renderItem={renderItem}
                    />
                </SwipeableRowProvider>
            </ListArea>
        </View>
    )
}

function TableHead({ columns, page }: { columns: ListColumns | null; page: DrivePage }) {
    if (!columns) return null
    return (
        <View className="px-4">
            <DataTableHeader<SortField>
                columns={columnsOf(columns, page)}
                trailing={<View style={{ width: ACTIONS_WIDTH }} />}
                sortField={page.view.sort.field}
                sortDirection={page.view.sort.direction}
                onSort={page.view.toggleSort}
            />
        </View>
    )
}
