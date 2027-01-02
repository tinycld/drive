import { Image } from '@tinycld/core/client/components/Image'
import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { getFileIconForMime } from '@tinycld/core/client/file-viewer/file-icons'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonIcon, ButtonText } from '@tinycld/core/client/ui/button'
import { formatBytes } from '@tinycld/core/shared/lib/format-utils'
import { Download, Folder } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { FlatList, Text, View } from 'react-native'
import { fullUrl, type SharedDownloads } from '../../hooks/use-shared-downloads'
import type { SharedList } from '../../hooks/use-shared-folder'
import type { SharedItem } from '../../lib/share-api'
import { sharePageHref } from '../../lib/share-routing'

interface RowsProps {
    token: string
    /** The folder of the address, empty for the one of the link. */
    asked: string
    list: SharedList
    downloads: SharedDownloads
}

/** A picture that does not load asks for the list again, one time for each item: its address can be too old. */
function usePictureError(reload: () => void) {
    const asked = useRef(new Set<string>())
    return (id: string) => {
        if (asked.current.has(id)) return
        asked.current.add(id)
        reload()
    }
}

export function SharedRows({ token, asked, list, downloads }: RowsProps) {
    const onPictureError = usePictureError(list.reload)
    return (
        <FlatList
            className="flex-1"
            data={list.items}
            keyExtractor={item => item.id}
            renderItem={({ item }) => (
                <SharedRow
                    item={item}
                    place={item.isFolder ? { folder: item.id } : { folder: asked, file: item.id }}
                    token={token}
                    downloads={downloads}
                    onPictureError={onPictureError}
                />
            )}
            ListEmptyComponent={EmptyFolder}
            ListFooterComponent={<MoreButton list={list} />}
        />
    )
}

function EmptyFolder() {
    return <Text className="p-6 text-center text-muted-foreground">This folder is empty.</Text>
}

function MoreButton({ list }: { list: SharedList }) {
    if (!list.hasMore) return null
    return (
        <View className="items-center p-3">
            <Button
                variant="outline"
                className="min-h-11"
                isDisabled={list.isLoadingMore}
                onPress={list.loadMore}
            >
                <ButtonText>{list.isLoadingMore ? 'Loading…' : 'Show more'}</ButtonText>
            </Button>
        </View>
    )
}

interface RowProps {
    item: SharedItem
    place: { folder?: string; file?: string }
    token: string
    downloads: SharedDownloads
    onPictureError: (id: string) => void
}

function SharedRow({ item, place, token, downloads, onPictureError }: RowProps) {
    const size = item.isFolder ? 'Folder' : formatBytes(item.size)
    return (
        <View
            testID={`share-item-${item.name}`}
            className="flex-row items-center gap-2 border-b border-border px-4"
        >
            <PressableLink
                href={sharePageHref(token, place)}
                className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3"
            >
                <RowPicture item={item} onError={() => onPictureError(item.id)} />
                <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-sm text-foreground">
                        {item.name}
                    </Text>
                    <Text className="text-xs text-muted-foreground">{size}</Text>
                </View>
            </PressableLink>
            <RowDownload item={item} onPress={() => downloads.downloadFile(item)} />
        </View>
    )
}

const PICTURE = { width: 40, height: 40 }

function RowPicture({ item, onError }: { item: SharedItem; onError: () => void }) {
    const [broken, setBroken] = useState<string>()
    // The address of a small picture ends after some minutes: the list then gives new ones
    const { thumbUrl } = item
    if (!thumbUrl || thumbUrl === broken) return <RowIcon item={item} />
    const fail = () => {
        setBroken(thumbUrl)
        onError()
    }
    return <Image url={fullUrl(thumbUrl)} style={PICTURE} onError={fail} />
}

function RowIcon({ item }: { item: SharedItem }) {
    const { icon: Icon, color } = item.isFolder
        ? { icon: Folder, color: 'muted-foreground' as const }
        : getFileIconForMime(item.mimeType)
    const iconColor = useThemeColor(color)
    return (
        <View className="items-center justify-center" style={PICTURE}>
            <Icon size={24} color={iconColor} />
        </View>
    )
}

function RowDownload({ item, onPress }: { item: SharedItem; onPress: () => void }) {
    if (item.isFolder || item.hasNoContent) return null
    return (
        <Button
            variant="outline"
            className="min-h-11 min-w-11"
            accessibilityLabel={`Download ${item.name}`}
            onPress={onPress}
        >
            <ButtonIcon as={Download} />
        </Button>
    )
}
