import { SwipeableRow } from '@tinycld/core/client/components/SwipeableRow'
import { memo } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import { useRow } from '../../hooks/use-row'
import { useRowActions } from '../../hooks/use-row-actions'
import type { RowList } from '../../hooks/use-row-list'
import { useSwipeActions } from '../../hooks/use-swipe-actions'
import { GRID_CELL } from '../../lib/grid-cell'
import { labelOf } from '../../lib/row-access'
import { Receiving } from '../dnd/Receiving'
import { ItemContextMenu, MoreButton } from './ItemMenu'
import { ItemThumb } from './ItemThumb'
import { SharedMark, StarButton } from './RowButtons'
import { textsOf } from './row-texts'

interface Props {
    item: DriveItem
    list: RowList
    isShared: boolean
    isStarred: boolean
}

/** A row of a phone, and of a list that is too narrow for its table. */
export const ItemCard = memo(function ItemCard({ item, list, isShared, isStarred }: Props) {
    const texts = textsOf(item, list)
    const row = useRow(item, list)
    const actions = useRowActions(item, list, isStarred)
    const label = labelOf(item.name, isStarred && 'Starred', isShared && 'Shared', texts.line)
    const swipe = useSwipeActions(item, list, isStarred)
    const card = (
        <ItemContextMenu item={item} list={list} isStarred={isStarred}>
            <Pressable
                testID={`drive-item-${item.name}`}
                accessibilityLabel={label}
                {...row.props}
                {...actions.a11y}
                className={`flex-row items-center gap-3 border-b border-border px-4 py-3 ${row.tone}`}
            >
                <Receiving isVisible={row.isReceiving} />
                <View
                    {...row.handle}
                    {...GRID_CELL}
                    className="min-w-0 flex-1 flex-row items-center gap-3"
                >
                    <ItemThumb item={item} size={40} />
                    <View className="min-w-0 flex-1 gap-0.5">
                        <View className="flex-row items-center gap-2">
                            <Text
                                numberOfLines={1}
                                className="shrink text-base font-medium text-foreground"
                            >
                                {item.name}
                            </Text>
                            <SharedMark isVisible={isShared} />
                        </View>
                        <Text numberOfLines={1} className="text-xs text-muted-foreground">
                            {texts.line}
                        </Text>
                    </View>
                </View>
                <View {...GRID_CELL} className="flex-row items-center gap-3">
                    <StarButton
                        isVisible={actions.canStar}
                        name={item.name}
                        isStarred={isStarred}
                        onPress={() => list.toggleStar(item.id)}
                    />
                    <MoreButton item={item} list={list} isStarred={isStarred} {...actions.menu} />
                </View>
            </Pressable>
        </ItemContextMenu>
    )
    // On the web, core draws the row alone
    return (
        <SwipeableRow rowId={item.id} actions={swipe}>
            {card}
        </SwipeableRow>
    )
})
