import type { ShareLinkChild, ShareLinkCrumb } from '@tinycld/app-generated/drive-api'
import { DefaultPublicPreviewFrame } from '@tinycld/core/components/public-share'
import { formatBytes, formatDate } from '@tinycld/core/lib/format-utils'
import { useThemeColor } from '@tinycld/core/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { Dialog } from '@tinycld/core/ui/dialog'
import { ArrowLeft, ChevronRight, Download, FileIcon, Folder } from 'lucide-react-native'
import { ActivityIndicator, FlatList, Image, Pressable, Text, View } from 'react-native'
import { usePublicFolderShare } from '../hooks/usePublicFolderShare'

type FolderShare = ReturnType<typeof usePublicFolderShare>

// The public page has nowhere to go back to, so the dialog cannot be
// dismissed; PublicShareLayout does the same for a file link.
const keepOpen = () => {}

/**
 * The public page of a share link to a folder, in the same full-size dialog
 * as a file link's page: browse its subfolders, preview or download each
 * file, or download the open folder as a zip. A preview replaces the folder
 * list in the dialog, rather than opening a second dialog on top of it.
 */
export function PublicFolderShare({ token, orgName }: { token: string; orgName: string }) {
    const share = usePublicFolderShare(token)
    const title = share.previewItem?.name ?? share.folderName

    return (
        <View className="flex-1 bg-background">
            <Dialog
                isOpen
                onClose={keepOpen}
                title={title}
                header={<ShareHeader share={share} orgName={orgName} />}
                size="full"
                presentation="dialog"
                testID="share-folder-dialog"
            >
                <View className="flex-1 overflow-hidden">
                    <FolderPane share={share} isVisible={share.previewItem == null} />
                    <FilePreview item={share.previewItem} />
                </View>
            </Dialog>
        </View>
    )
}

function ShareHeader({ share, orgName }: { share: FolderShare; orgName: string }) {
    if (share.previewItem) {
        return (
            <PreviewHeader
                item={share.previewItem}
                onBack={share.closePreview}
                onDownload={share.downloadItem}
            />
        )
    }
    const subtitle = orgName ? `Shared from ${orgName}` : 'Shared folder'
    return (
        <View className="flex-row items-center px-4 py-3 gap-3 border-b border-border">
            <View className="flex-1 gap-1">
                <Text numberOfLines={1} className="text-foreground text-base font-semibold">
                    {share.folderName}
                </Text>
                <Text numberOfLines={1} className="text-muted-foreground text-xs">
                    {subtitle}
                </Text>
            </View>
            <Button
                variant="outline"
                size="sm"
                onPress={share.downloadAll}
                accessibilityLabel="Download all as zip"
            >
                <ButtonText>Download all</ButtonText>
            </Button>
        </View>
    )
}

function FolderPane({ share, isVisible }: { share: FolderShare; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View className="flex-1">
            <Breadcrumbs path={share.path} onOpen={share.openFolder} />
            <FolderBody
                isLoading={share.isLoading}
                errorMessage={share.errorMessage}
                items={share.items}
                onOpen={share.openItem}
                onDownload={share.downloadItem}
            />
        </View>
    )
}

function Breadcrumbs({ path, onOpen }: { path: ShareLinkCrumb[]; onOpen: (id: string) => void }) {
    if (path.length < 2) return null

    const crumbs = path.map((crumb, index) => (
        <Crumb key={crumb.id} crumb={crumb} hasSeparator={index > 0} onOpen={onOpen} />
    ))

    return (
        <View
            className="flex-row flex-wrap items-center gap-1 px-4 py-2 border-b border-border"
            accessibilityLabel="Folder path"
        >
            {crumbs}
        </View>
    )
}

function Crumb({
    crumb,
    hasSeparator,
    onOpen,
}: {
    crumb: ShareLinkCrumb
    hasSeparator: boolean
    onOpen: (id: string) => void
}) {
    const mutedColor = useThemeColor('muted-foreground')
    return (
        <View className="flex-row items-center gap-1">
            <Separator isVisible={hasSeparator} color={mutedColor} />
            <Pressable onPress={() => onOpen(crumb.id)} accessibilityRole="link" hitSlop={6}>
                <Text numberOfLines={1} className="text-muted-foreground text-sm">
                    {crumb.name}
                </Text>
            </Pressable>
        </View>
    )
}

function Separator({ isVisible, color }: { isVisible: boolean; color: string }) {
    if (!isVisible) return null
    return <ChevronRight size={14} color={color} />
}

function FolderBody({
    isLoading,
    errorMessage,
    items,
    onOpen,
    onDownload,
}: {
    isLoading: boolean
    errorMessage: string
    items: ShareLinkChild[]
    onOpen: (item: ShareLinkChild) => void
    onDownload: (item: ShareLinkChild) => void
}) {
    if (isLoading) {
        return (
            <View className="flex-1 items-center justify-center">
                <ActivityIndicator size="large" />
            </View>
        )
    }
    if (errorMessage) return <CenteredMessage text={errorMessage} />
    if (items.length === 0) return <CenteredMessage text="This folder is empty." />

    return (
        <FlatList
            data={items}
            keyExtractor={item => item.id}
            renderItem={({ item }) => (
                <FolderRow item={item} onOpen={onOpen} onDownload={onDownload} />
            )}
        />
    )
}

function CenteredMessage({ text }: { text: string }) {
    return (
        <View className="flex-1 items-center justify-center px-6">
            <Text className="text-muted-foreground text-center text-sm">{text}</Text>
        </View>
    )
}

function rowDetails(item: ShareLinkChild) {
    const updated = item.updated ? formatDate(item.updated) : ''
    if (item.is_folder) return updated
    return [formatBytes(item.size), updated].filter(Boolean).join(' · ')
}

function rowLabel(item: ShareLinkChild) {
    if (item.is_folder) return `Open folder ${item.name}`
    return `Preview ${item.name}`
}

function FolderRow({
    item,
    onOpen,
    onDownload,
}: {
    item: ShareLinkChild
    onOpen: (item: ShareLinkChild) => void
    onDownload: (item: ShareLinkChild) => void
}) {
    const mutedColor = useThemeColor('muted-foreground')

    return (
        <View className="flex-row items-center gap-3 px-4 py-2 border-b border-border">
            <Pressable
                onPress={() => onOpen(item)}
                className="flex-1 flex-row items-center gap-3"
                accessibilityRole="button"
                accessibilityLabel={rowLabel(item)}
            >
                <ItemIcon item={item} />
                <View className="flex-1 gap-0.5">
                    <Text numberOfLines={1} className="text-foreground text-sm">
                        {item.name}
                    </Text>
                    <Text numberOfLines={1} className="text-muted-foreground text-xs">
                        {rowDetails(item)}
                    </Text>
                </View>
            </Pressable>
            <DownloadButton
                isVisible={!item.is_folder}
                name={item.name}
                color={mutedColor}
                onPress={() => onDownload(item)}
            />
        </View>
    )
}

function DownloadButton({
    isVisible,
    name,
    color,
    onPress,
}: {
    isVisible: boolean
    name: string
    color: string
    onPress: () => void
}) {
    if (!isVisible) return null
    return (
        <Pressable
            onPress={onPress}
            className="p-1.5 rounded-md"
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Download ${name}`}
        >
            <Download size={18} color={color} />
        </Pressable>
    )
}

function ItemIcon({ item }: { item: ShareLinkChild }) {
    const mutedColor = useThemeColor('muted-foreground')
    if (item.thumbnail_url) {
        return (
            <Image
                source={{ uri: item.thumbnail_url }}
                className="w-9 h-9 rounded"
                resizeMode="cover"
                accessibilityIgnoresInvertColors
            />
        )
    }
    const Icon = item.is_folder ? Folder : FileIcon
    return (
        <View className="w-9 h-9 items-center justify-center">
            <Icon size={22} color={mutedColor} />
        </View>
    )
}

function PreviewHeader({
    item,
    onBack,
    onDownload,
}: {
    item: ShareLinkChild
    onBack: () => void
    onDownload: (item: ShareLinkChild) => void
}) {
    const mutedColor = useThemeColor('muted-foreground')
    return (
        <View className="flex-row items-center px-4 py-3 gap-3 border-b border-border">
            <Pressable
                onPress={onBack}
                className="p-1.5 rounded-md"
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Back to folder"
            >
                <ArrowLeft size={18} color={mutedColor} />
            </Pressable>
            <Text numberOfLines={1} className="flex-1 text-foreground text-base font-semibold">
                {item.name}
            </Text>
            <Pressable
                onPress={() => onDownload(item)}
                className="p-1.5 rounded-md"
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Download ${item.name}`}
            >
                <Download size={18} color={mutedColor} />
            </Pressable>
        </View>
    )
}

function FilePreview({ item }: { item: ShareLinkChild | null }) {
    if (!item) return null
    return (
        <View className="flex-1 overflow-hidden" testID="share-folder-preview">
            <DefaultPublicPreviewFrame
                name={item.name}
                mimeType={item.mime_type}
                category={item.category}
                fileUrl={item.file_url}
                thumbnailUrl={item.thumbnail_url}
                size={item.size}
            />
        </View>
    )
}
