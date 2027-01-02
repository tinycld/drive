import { Pressable, Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { useRow } from '../../hooks/use-row'
import { GRID_CELL } from '../../lib/grid-cell'
import { Receiving } from '../dnd/Receiving'
import { ItemContextMenu, MoreButton } from './ItemMenu'
import { ItemThumb } from './ItemThumb'
import { SharedMark, StarButton } from './RowButtons'
import { textsOf } from './row-texts'

export function GridCard({ item, page }: { item: DriveItem; page: DrivePage }) {
    const texts = textsOf(item, page)
    const row = useRow(item, page)
    return (
        <ItemContextMenu item={item} page={page}>
            <Pressable
                testID={`drive-item-${item.name}`}
                accessibilityLabel={texts.label}
                {...row.props}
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
                    <SharedMark isVisible={page.marks.shared.has(item.id)} />
                    <StarButton
                        isVisible={page.canWrite && !page.isTrash && !page.unstarrable.has(item.id)}
                        name={item.name}
                        isStarred={page.marks.stateByItem.get(item.id)?.is_starred ?? false}
                        onPress={() => page.toggleStar(item.id)}
                    />
                    <MoreButton item={item} page={page} />
                </View>
            </Pressable>
        </ItemContextMenu>
    )
}
