import { getFileIconForMime } from '@tinycld/core/client/file-viewer/file-icons'
import { Thumbnail } from '@tinycld/core/client/file-viewer/Thumbnail'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Folder } from 'lucide-react-native'
import { View } from 'react-native'
import type { DriveItem } from '../../hooks/use-items'

// The sizes of `thumbs` of the field `file` (`schema.ts`)
const SMALL = '96x96'
const LARGE = '400x0'

/** The small picture of an image or of a document, and else the icon of its type. */
export function ItemThumb({ item, size }: { item: DriveItem; size: number }) {
    const mimeType = item.mimeType ?? ''
    const hasPicture = Boolean(item.preview) || mimeType.startsWith('image/')
    if (item.isFolder || !item.file || !hasPicture) return <KindIcon item={item} size={size} />
    const source = {
        fileId: item.file,
        displayName: item.name,
        mimeType,
        size: item.size,
        thumbnailFileId: item.preview ?? undefined,
        thumbnailSize: size > 96 ? LARGE : SMALL,
    }
    return <Thumbnail source={source} size={size} />
}

function KindIcon({ item, size }: { item: DriveItem; size: number }) {
    const { icon, color } = item.isFolder
        ? { icon: Folder, color: 'muted-foreground' as const }
        : getFileIconForMime(item.mimeType ?? '')
    const iconColor = useThemeColor(color)
    const Icon = icon
    return (
        <View
            className="shrink-0 items-center justify-center"
            style={{ width: size, height: size }}
        >
            <Icon size={Math.round(size * 0.6)} color={iconColor} />
        </View>
    )
}
