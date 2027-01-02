import { ContentHeading } from '@tinycld/core/client/components/ContentHeading'
import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { useSafeAreaPadding } from '@tinycld/core/client/lib/use-safe-area'
import { Button, ButtonIcon, ButtonText } from '@tinycld/core/client/ui/button'
import { Download } from 'lucide-react-native'
import { Text, View } from 'react-native'
import type { SharedDownloads } from '../../hooks/use-shared-downloads'
import type { SharedList } from '../../hooks/use-shared-folder'
import type { SharedFolderRef } from '../../lib/share-api'
import { sharePageHref } from '../../lib/share-routing'
import { zipBoundText } from '../../lib/share-texts'
import { StaleNotice } from './SharedStates'

interface HeaderProps {
    token: string
    list: SharedList
    folder: SharedFolderRef
    orgName?: string
    downloads: SharedDownloads
}

export function SharedFolderHeader({ token, list, folder, orgName, downloads }: HeaderProps) {
    const { paddingBottom: _, ...padding } = useSafeAreaPadding({ horizontal: 16, top: 8 })
    const bound = zipBoundText(list.items, list.hasMore)
    return (
        <View className="border-b border-border">
            <View className="pb-2" style={padding}>
                <SharedPath token={token} path={list.path} />
                <View className="flex-row flex-wrap items-center gap-3">
                    <View className="min-h-11 min-w-0 flex-1 justify-center">
                        <ContentHeading
                            step={folder.id}
                            takesFocusOnMount={false}
                            aria-level={1}
                            numberOfLines={1}
                            className="text-base font-semibold text-foreground"
                        >
                            {folder.name}
                        </ContentHeading>
                        <SharedFrom name={orgName} />
                    </View>
                    <Button
                        className="min-h-11"
                        isDisabled={bound !== null || downloads.isZipping}
                        onPress={() => downloads.downloadFolder(folder)}
                    >
                        <ButtonIcon as={Download} />
                        <ButtonText>Download all</ButtonText>
                    </Button>
                </View>
                <ZipBound text={bound} />
            </View>
            <StaleNotice isVisible={list.error !== null} onRetry={list.reload} />
        </View>
    )
}

/** The folders from the one of the link to the one above this one. */
function SharedPath({ token, path }: { token: string; path: SharedFolderRef[] }) {
    const above = path.slice(0, -1)
    if (above.length === 0) return null
    const crumbs = above.map((folder, at) => (
        <View key={folder.id} className="min-w-0 flex-row items-center">
            <PressableLink
                // The folder of the link has the address of the link itself
                href={sharePageHref(token, { folder: at === 0 ? undefined : folder.id })}
                accessibilityLabel={`Breadcrumb: ${folder.name}`}
                className="min-h-11 min-w-0 justify-center px-1"
            >
                <Text numberOfLines={1} className="text-sm text-muted-foreground">
                    {folder.name}
                </Text>
            </PressableLink>
            <Text aria-hidden className="text-sm text-muted-foreground">
                /
            </Text>
        </View>
    ))
    return <View className="flex-row flex-wrap items-center">{crumbs}</View>
}

function SharedFrom({ name }: { name?: string }) {
    if (!name) return null
    return (
        <Text numberOfLines={1} className="text-xs text-muted-foreground">
            Shared from {name}
        </Text>
    )
}

function ZipBound({ text }: { text: string | null }) {
    if (text === null) return null
    return <Text className="text-sm text-muted-foreground">{text}</Text>
}
