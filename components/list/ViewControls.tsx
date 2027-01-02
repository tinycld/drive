import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Menu } from '@tinycld/core/client/ui/menu'
import { ArrowUpDown, LayoutGrid, List, type LucideIcon } from 'lucide-react-native'
import { Pressable, View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { SortField } from '../../lib/list-sort'

export function ViewToggle({ page }: { page: DrivePage }) {
    return (
        <View accessibilityLabel="View mode" className="flex-row">
            <ModeButton page={page} mode="list" label="List view" icon={List} />
            <ModeButton page={page} mode="grid" label="Grid view" icon={LayoutGrid} />
        </View>
    )
}

interface ModeButtonProps {
    page: DrivePage
    mode: 'list' | 'grid'
    label: string
    icon: LucideIcon
}

function ModeButton({ page, mode, label, icon: Icon }: ModeButtonProps) {
    const isActive = page.view.mode === mode
    const color = useThemeColor(isActive ? 'foreground' : 'muted-foreground')
    const touchTarget = useTouchTarget()
    return (
        <Pressable
            testID={`drive-view-${mode}`}
            accessibilityRole="button"
            accessibilityLabel={label}
            aria-pressed={isActive}
            className={`items-center justify-center rounded p-2 ${isActive ? 'bg-muted' : ''} ${touchTarget}`}
            onPress={() => page.view.setMode(mode)}
        >
            <Icon size={16} color={color} />
        </Pressable>
    )
}

const SORTS: readonly { field: SortField; label: string; trashLabel?: string }[] = [
    { field: 'name', label: 'Name' },
    { field: 'owner', label: 'Owner' },
    { field: 'updated', label: 'Date modified' },
    { field: 'trashed_at', label: 'Date deleted' },
    { field: 'size', label: 'File size' },
]

const NOT_IN_TRASH: SortField[] = ['owner', 'updated']

/** The rows of the order of the list, for a menu. */
export function SortItems({ page }: { page: DrivePage }) {
    const { sort, toggleSort } = page.view
    const offered = SORTS.filter(({ field }) => {
        if (field === 'owner' && !page.canSortByOwner) return false
        return page.isTrash ? !NOT_IN_TRASH.includes(field) : field !== 'trashed_at'
    })
    const items = offered.map(({ field, label }) => {
        const isActive = sort.field === field
        const arrow = sort.direction === 'asc' ? ' ↑' : ' ↓'
        return (
            <Menu.CheckboxItem
                key={field}
                label={isActive ? `${label}${arrow}` : label}
                isChecked={isActive}
                onToggle={() => toggleSort(field)}
            />
        )
    })
    return <>{items}</>
}

/** In the grid, there is no head of a table to sort with. */
export function SortMenu({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    const color = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    if (!isVisible) return null
    return (
        <Menu
            trigger={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Sort files"
                    className={`items-center justify-center p-2 ${touchTarget}`}
                >
                    <ArrowUpDown size={18} color={color} />
                </Pressable>
            }
            placement="bottom-end"
            title="Sort by"
        >
            <SortItems page={page} />
        </Menu>
    )
}
