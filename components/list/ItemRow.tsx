import { Pressable, Text, type TextStyle, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { useRow } from '../../hooks/use-row'
import { GRID_CELL } from '../../lib/grid-cell'
import { ACTIONS_WIDTH, DATE_WIDTH, type ListColumns, SIZE_WIDTH } from '../../lib/list-columns'
import { Receiving } from '../dnd/Receiving'
import { ItemContextMenu, MoreButton } from './ItemMenu'
import { ItemThumb } from './ItemThumb'
import { SharedMark, StarButton } from './RowButtons'
import { textsOf } from './row-texts'

const DATE_STYLE = { width: DATE_WIDTH }
const SIZE_STYLE = { width: SIZE_WIDTH }
const OWNER_STYLE = { flex: 1 }

interface ItemRowProps {
    item: DriveItem
    page: DrivePage
    columns: ListColumns
}

/** A row of the table of a wide window. */
export function ItemRow({ item, page, columns }: ItemRowProps) {
    const texts = textsOf(item, page)
    const row = useRow(item, page)
    return (
        <ItemContextMenu item={item} page={page}>
            <Pressable
                testID={`drive-item-${item.name}`}
                // Not a button: the row has buttons of its own
                accessibilityLabel={texts.label}
                {...row.props}
                className={`flex-row items-center border-b border-border px-3 py-2.5 ${row.tone}`}
            >
                <Receiving isVisible={row.isReceiving} />
                <View
                    {...row.handle}
                    {...GRID_CELL}
                    className="min-w-0 flex-1 flex-row items-center"
                >
                    <View className="min-w-0 flex-row items-center gap-2.5" style={{ flex: 3 }}>
                        <ItemThumb item={item} size={28} />
                        <Text
                            numberOfLines={1}
                            className="shrink text-[13px] font-medium text-foreground"
                        >
                            {item.name}
                        </Text>
                        <SharedMark isVisible={page.marks.shared.has(item.id)} />
                    </View>
                    <Cell
                        isVisible={columns.owner && !page.isTrash}
                        style={OWNER_STYLE}
                        text={texts.owner}
                    />
                    <Cell isVisible={columns.date} style={DATE_STYLE} text={texts.date} />
                    <Cell isVisible={columns.size} style={SIZE_STYLE} text={texts.size} />
                </View>
                <View
                    {...GRID_CELL}
                    className="shrink-0 flex-row items-center justify-end"
                    style={{ width: ACTIONS_WIDTH }}
                >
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

function Cell({ isVisible, style, text }: { isVisible: boolean; style: TextStyle; text: string }) {
    if (!isVisible) return null
    return (
        <Text numberOfLines={1} className="text-xs text-muted-foreground" style={style}>
            {text}
        </Text>
    )
}
