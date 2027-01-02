import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import {
    Drawer,
    DrawerBackdrop,
    DrawerBody,
    DrawerCloseButton,
    DrawerContent,
    DrawerHeader,
} from '@tinycld/core/client/ui/drawer'
import { X } from 'lucide-react-native'
import { useIsFocused } from 'one'
import { Text, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { marksOf, useMarkSets, useRowList } from '../../hooks/use-row-list'
import { useDetailsStore } from '../../stores/details-store'
import { MoreButton } from '../list/ItemMenu'
import { ItemThumb } from '../list/ItemThumb'
import { DetailsContent } from './DetailsContent'

/** Beside the list on a wide window, over it on a narrower one, and from below on a phone. */
export function DetailsPanel({ page }: { page: DrivePage }) {
    const itemId = useDetailsStore(s => s.itemId)
    const close = useDetailsStore(s => s.close)
    const breakpoint = useBreakpoint()
    const color = useThemeColor('muted-foreground')
    // A page stays mounted behind another one, and only the one in front has a panel
    const isInFront = useIsFocused()
    const list = useRowList(page)
    const marks = useMarkSets(page)
    // An item that leaves the list takes its panel with it
    const item = page.items.find(listed => listed.id === itemId)
    if (!item || !isInFront) return null
    return (
        <Drawer
            isOpen
            onClose={close}
            anchor={breakpoint === 'mobile' ? 'bottom' : 'right'}
            size="md"
            presentation={breakpoint === 'desktop' ? 'inline' : 'overlay'}
        >
            <DrawerBackdrop hasOwnClose />
            <DrawerContent testID="drive-detail-panel">
                <DrawerHeader>
                    <Text
                        numberOfLines={2}
                        className="flex-1 text-base font-semibold text-foreground"
                    >
                        {item.name}
                    </Text>
                    <MoreButton item={item} list={list} {...marksOf(marks, item.id)} />
                    <DrawerCloseButton accessibilityLabel="Close details panel">
                        <X size={18} color={color} />
                    </DrawerCloseButton>
                </DrawerHeader>
                <DrawerBody>
                    <View className="items-center py-6">
                        <ItemThumb item={item} size={120} />
                    </View>
                    <DetailsContent item={item} page={page} />
                </DrawerBody>
            </DrawerContent>
        </Drawer>
    )
}
