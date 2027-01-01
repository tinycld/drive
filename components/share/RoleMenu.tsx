import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Menu } from '@tinycld/core/client/ui/menu'
import { ChevronDown } from 'lucide-react-native'
import { Pressable, Text } from 'react-native'
import { ROLE_OPTIONS, roleLabel } from '../../lib/share-roles'
import type { ShareRole } from '../../shared/roles'

interface Props {
    value: ShareRole
    /** What a screen reader says of the button. */
    label: string
    onChange: (role: ShareRole) => void
}

export function RoleMenu({ value, label, onChange }: Props) {
    const color = useThemeColor('muted-foreground')
    const items = ROLE_OPTIONS.map(option => (
        <Menu.Item
            key={option.value}
            label={option.label}
            isSelected={option.value === value}
            onSelect={() => onChange(option.value)}
        />
    ))
    return (
        <Menu
            trigger={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    className="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5"
                >
                    <Text className="text-[13px] font-medium text-foreground">
                        {roleLabel(value)}
                    </Text>
                    <ChevronDown size={14} color={color} />
                </Pressable>
            }
            placement="bottom-end"
            presentation="popover"
            title="Role"
        >
            {items}
        </Menu>
    )
}
