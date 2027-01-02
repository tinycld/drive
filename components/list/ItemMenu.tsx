import { ContextMenu } from '@tinycld/core/client/components/ContextMenu'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Menu } from '@tinycld/core/client/ui/menu'
import { EllipsisVertical } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'
import type { RowList } from '../../hooks/use-row-list'
import { ItemMenuRows } from './ItemMenuRows'
import { OWN_TOUCH } from './RowButtons'

interface Props {
    item: DriveItem
    list: RowList
    isStarred: boolean
}

/** Right click on web, a long press on a device. */
export function ItemContextMenu({ children, ...props }: Props & { children: ReactNode }) {
    return <ContextMenu content={() => <ItemMenuRows {...props} />}>{children}</ContextMenu>
}

// With neither, the menu keeps its state itself
interface MoreButtonProps extends Props {
    isOpen?: boolean
    onOpenChange?: (isOpen: boolean) => void
}

/** The button "⋯" of a row, with the same menu. */
export function MoreButton({ isOpen, onOpenChange, ...props }: MoreButtonProps) {
    const color = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    return (
        <Menu
            trigger={
                <Pressable
                    {...OWN_TOUCH}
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
            isOpen={isOpen}
            onOpenChange={onOpenChange}
            placement="bottom-end"
            title="File actions"
        >
            <ItemMenuRows {...props} />
        </Menu>
    )
}
