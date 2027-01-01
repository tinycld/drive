import { ContextMenu } from '@tinycld/core/client/components/ContextMenu'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Menu } from '@tinycld/core/client/ui/menu'
import { EllipsisVertical } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { ItemMenuRows } from './ItemMenuRows'

interface Props {
    item: DriveItem
    page: DrivePage
}

/** Right click on web, a long press on a device. */
export function ItemContextMenu({ item, page, children }: Props & { children: ReactNode }) {
    return (
        <ContextMenu content={() => <ItemMenuRows item={item} page={page} />}>
            {children}
        </ContextMenu>
    )
}

/** The button "⋯" of a row, with the same menu. */
export function MoreButton({ item, page }: Props) {
    const color = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    return (
        <Menu
            trigger={
                <Pressable
                    accessibilityRole="button"
                    // No name of the item: a row is found by a name that has it
                    accessibilityLabel="More actions"
                    className={`items-center justify-center p-1 ${touchTarget}`}
                    // The row below the button opens a folder
                    onPress={event => event.stopPropagation()}
                >
                    <EllipsisVertical size={16} color={color} />
                </Pressable>
            }
            placement="bottom-end"
            title="File actions"
        >
            <ItemMenuRows item={item} page={page} />
        </Menu>
    )
}
