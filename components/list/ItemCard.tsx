import { Pressable, Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { ItemContextMenu, MoreButton } from './ItemMenu'
import { ItemThumb } from './ItemThumb'
import { SharedMark, StarButton } from './RowButtons'
import { pressOf } from './row-press'
import { textsOf } from './row-texts'

/** A row of a phone, and of a list that is too narrow for its table. */
export function ItemCard({ item, page }: { item: DriveItem; page: DrivePage }) {
    const texts = textsOf(item, page)
    return (
        <ItemContextMenu item={item} page={page}>
            <Pressable
                testID={`drive-item-${item.name}`}
                accessibilityLabel={texts.label}
                onPress={pressOf(item, page)}
                className="flex-row items-center gap-3 border-b border-border bg-background px-4 py-3"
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
                        <SharedMark isVisible={page.marks.shared.has(item.id)} />
                    </View>
                    <Text numberOfLines={1} className="text-xs text-muted-foreground">
                        {texts.line}
                    </Text>
                </View>
                <StarButton
                    isVisible={page.canWrite && !page.isTrash}
                    name={item.name}
                    isStarred={page.marks.stateByItem.get(item.id)?.is_starred ?? false}
                    onPress={() => page.toggleStar(item.id)}
                />
                <MoreButton item={item} page={page} />
            </Pressable>
        </ItemContextMenu>
    )
}
