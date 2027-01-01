import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Lock } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { ShareLinks } from '../../hooks/use-share-links'
import { LinkRow } from './LinkRow'

interface Props {
    links: ShareLinks
    isFolder: boolean
    canChange: boolean
}

export function LinkSection({ links, isFolder, canChange }: Props) {
    const rows = links.open.map(link => (
        <LinkRow
            key={link.id}
            link={link}
            links={links}
            isFolder={isFolder}
            canChange={canChange}
        />
    ))
    const isNone = links.isReady && links.open.length === 0
    return (
        <View className="pb-4">
            <View className="mb-3 flex-row items-center gap-2">
                <Text
                    accessibilityRole="header"
                    className="text-base font-semibold text-foreground"
                >
                    General access
                </Text>
                <HelpIcon topic="drive:public-links" size={16} />
            </View>
            {rows}
            <Restricted links={links} isVisible={isNone} canChange={canChange} />
            <Closed isVisible={isNone && links.hasClosed} />
            <LoadFailed isVisible={links.isError} onRetry={links.retry} />
        </View>
    )
}

function LoadFailed({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-sm text-muted-foreground">The links did not load.</Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Try again</ButtonText>
            </Button>
        </View>
    )
}

function Restricted({
    links,
    isVisible,
    canChange,
}: {
    links: ShareLinks
    isVisible: boolean
    canChange: boolean
}) {
    const color = useThemeColor('muted-foreground')
    if (!isVisible) return null
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel="Restricted"
            accessibilityHint="Creates a public link anyone can view"
            disabled={!canChange || links.isMaking}
            onPress={() => links.make()}
            className="flex-row items-center gap-3 py-1.5"
        >
            <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
                <Lock size={16} color={color} />
            </View>
            <View className="min-w-0 flex-1 gap-px">
                <Text className="text-[13px] font-medium text-foreground">Restricted</Text>
                <Text className="text-xs text-muted-foreground">
                    Only people with access can open with the link
                </Text>
            </View>
        </Pressable>
    )
}

function Closed({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="text-xs text-muted-foreground">
            A closed link does not work. Make a new one.
        </Text>
    )
}
