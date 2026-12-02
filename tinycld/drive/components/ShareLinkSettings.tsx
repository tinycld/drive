import { formatDate, formatTimeAgo } from '@tinycld/core/lib/format-utils'
import { useThemeColor } from '@tinycld/core/lib/use-app-theme'
import { useServerActionState } from '@tinycld/core/lib/use-writes-available'
import { Menu } from '@tinycld/core/ui/menu'
import { ChevronDown } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { SHARE_LINK_EXPIRY_OPTIONS, type ShareLinkExpiryDays } from '../hooks/useShareLink'

interface ShareLinkSettingsProps {
    expiresAt: string
    downloadCount: number
    lastAccessedAt: string
    onChangeExpiry: (days: ShareLinkExpiryDays) => void
}

function expiryLabel(expiresAt: string): string {
    if (!expiresAt) return 'Never expires'
    return `Expires ${formatDate(expiresAt.replace(' ', 'T'))}`
}

function lastOpenedLabel(lastAccessedAt: string): string {
    if (!lastAccessedAt) return 'Not opened yet'
    return `Last opened ${formatTimeAgo(lastAccessedAt)}`
}

function downloadsLabel(count: number): string {
    return count === 1 ? '1 download' : `${count} downloads`
}

/** The expiry control and the use counters of one public link. */
export function ShareLinkSettings({
    expiresAt,
    downloadCount,
    lastAccessedAt,
    onChangeExpiry,
}: ShareLinkSettingsProps) {
    const mutedColor = useThemeColor('muted-foreground')
    const expiryState = useServerActionState({
        accessibilityHint: 'Changes when the public link stops working',
    })
    const expiry = expiryLabel(expiresAt)
    const usage = `${downloadsLabel(downloadCount)} · ${lastOpenedLabel(lastAccessedAt)}`

    return (
        <View className="mt-3 gap-2">
            <View className="flex-row items-center gap-2">
                <Text className="text-muted-foreground text-[12px]">Link expires</Text>
                <Menu
                    trigger={
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Link expiry: ${expiry}`}
                            accessibilityHint={expiryState.accessibilityHint}
                            disabled={expiryState.isDisabled}
                            className="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5"
                        >
                            <Text className="text-foreground text-[12px] font-medium">
                                {expiry}
                            </Text>
                            <ChevronDown size={14} color={mutedColor} />
                        </Pressable>
                    }
                    placement="bottom-start"
                    presentation="popover"
                    title="Link expires"
                >
                    <ExpiryItems onSelect={onChangeExpiry} isNever={!expiresAt} />
                </Menu>
            </View>
            <Text className="text-muted-foreground text-[12px]" testID="share-link-usage">
                {usage}
            </Text>
        </View>
    )
}

function ExpiryItems({
    onSelect,
    isNever,
}: {
    onSelect: (days: ShareLinkExpiryDays) => void
    isNever: boolean
}) {
    return SHARE_LINK_EXPIRY_OPTIONS.map(option => (
        <Menu.Item
            key={option.value}
            label={option.label}
            isSelected={option.value === 0 && isNever}
            onSelect={() => onSelect(option.value)}
        />
    ))
}
