import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { ChevronDown, Globe } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { ShareLink, ShareLinks } from '../../hooks/use-share-links'
import { EXPIRY_OPTIONS, endOfLink, endText, usageText } from '../../lib/link-texts'
import { RoleMenu } from './RoleMenu'

export interface LinkRowProps {
    link: ShareLink
    links: ShareLinks
    isFolder: boolean
    /** The user can change the link. The owner of the item can always close it. */
    canChange: boolean
}

/** One open link: who it lets in, what it lets them do, when it ends and what it was used for. */
export function LinkRow({ link, links, isFolder, canChange }: LinkRowProps) {
    const color = useThemeColor('success')
    const isCopied = links.copied === link.token
    return (
        <View className="mb-3 gap-2" testID="share-link-row">
            <View className="flex-row items-center gap-3">
                <View className="size-9 items-center justify-center rounded-full bg-success/20">
                    <Globe size={16} color={color} />
                </View>
                <View className="min-w-0 flex-1 gap-px">
                    <Text className="text-[13px] font-medium text-foreground">
                        Anyone with the link
                    </Text>
                    <Text className="text-xs text-muted-foreground">
                        Anyone on the internet with the link can open this
                    </Text>
                </View>
                <LinkRole link={link} links={links} isVisible={canChange && !isFolder} />
            </View>
            <View className="flex-row gap-2">
                <Button variant="outline" size="sm" onPress={() => links.copy(link.token)}>
                    <ButtonText>{isCopied ? 'Copied!' : 'Copy public link'}</ButtonText>
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    onPress={() => links.change({ link: link.id, isActive: false })}
                >
                    <ButtonText>Revoke</ButtonText>
                </Button>
            </View>
            <View className="flex-row flex-wrap items-center gap-2">
                <Expiry link={link} links={links} isVisible={canChange} />
                <Text className="text-xs text-muted-foreground" testID="share-link-usage">
                    {usageText(link.downloads, link.last_used_at)}
                </Text>
            </View>
        </View>
    )
}

function LinkRole({
    link,
    links,
    isVisible,
}: {
    link: ShareLink
    links: ShareLinks
    isVisible: boolean
}) {
    if (!isVisible) return null
    return (
        <RoleMenu
            value={link.role}
            label="Link role"
            onChange={role => links.change({ link: link.id, role })}
        />
    )
}

function Expiry({
    link,
    links,
    isVisible,
}: {
    link: ShareLink
    links: ShareLinks
    isVisible: boolean
}) {
    const color = useThemeColor('muted-foreground')
    if (!isVisible) return null
    const text = endText(link.expires_at, Date.now())
    const options = EXPIRY_OPTIONS.map(option => (
        <Menu.Item
            key={option.days}
            label={option.label}
            isSelected={option.days === 0 && !link.expires_at}
            onSelect={() =>
                links.change({ link: link.id, expiresAt: endOfLink(option.days, Date.now()) })
            }
        />
    ))
    return (
        <Menu
            trigger={
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Link expiry: ${text}`}
                    className="flex-row items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5"
                >
                    <Text className="text-xs font-medium text-foreground">{text}</Text>
                    <ChevronDown size={14} color={color} />
                </Pressable>
            }
            placement="bottom-start"
            presentation="popover"
            title="Link expires"
        >
            {options}
        </Menu>
    )
}
