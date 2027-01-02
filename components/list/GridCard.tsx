import { memo } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import { useRow } from '../../hooks/use-row'
import { useRowActions } from '../../hooks/use-row-actions'
import type { RowList } from '../../hooks/use-row-list'
import { GRID_CELL } from '../../lib/grid-cell'
import { labelOf } from '../../lib/row-access'
import { Receiving } from '../dnd/Receiving'
import { ItemContextMenu, MoreButton } from './ItemMenu'
import { ItemThumb } from './ItemThumb'
import { SharedMark, StarButton } from './RowButtons'

interface Props {
    item: DriveItem
    list: RowList
    isShared: boolean
    isStarred: boolean
}

export const GridCard = memo(function GridCard({ item, list, isShared, isStarred }: Props) {
    const row = useRow(item, list)
    const actions = useRowActions(item, list, isStarred)
    const label = labelOf(item.name, isStarred && 'Starred', isShared && 'Shared')
    return (
        <ItemContextMenu item={item} list={list} isStarred={isStarred}>
            <Pressable
                testID={`drive-item-${item.name}`}
                accessibilityLabel={label}
                {...row.props}
                {...actions.a11y}
                className={`h-[168px] gap-1.5 rounded-xl border border-border p-2 ${row.tone}`}
            >
                <Receiving isVisible={row.isReceiving} />
                <View
                    {...row.handle}
                    {...GRID_CELL}
                    className="flex-1 items-center justify-center overflow-hidden"
                >
                    <ItemThumb item={item} size={item.isFolder ? 64 : 110} />
                </View>
                <View {...GRID_CELL} className="flex-row items-center gap-1.5">
                    <Text
                        numberOfLines={1}
                        className="flex-1 text-[13px] font-medium text-foreground"
                    >
                        {item.name}
                    </Text>
                    <SharedMark isVisible={isShared} />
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
})
