import {
    type UploadingFile,
    uploadProgress,
    useUploadsForScope,
} from '@tinycld/core/client/file-viewer/upload-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { formatBytes } from '@tinycld/core/shared/lib/format-utils'
import { File, X } from 'lucide-react-native'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { uploadScope, useUploads } from '../../hooks/use-uploads'

interface Props {
    folder: string | null
    /** The ids of the items of the list. */
    shownIds: string[]
    isVisible: boolean
}

/** The uploads that run or failed, above the items of their folder. */
export function UploadRows({ folder, shownIds, isVisible }: Props) {
    const uploads = useUploadsForScope(uploadScope(folder))
    const { retry, cancel } = useUploads(folder)
    const shown = new Set(shownIds)
    // The item is in the list before the server answers. A failed row stays, also then: its answer can be lost
    const pending = uploads.filter(upload => upload.status === 'error' || !shown.has(upload.id))
    const rows = pending.map(upload => (
        <UploadRow key={upload.id} upload={upload} onRetry={retry} onCancel={cancel} />
    ))
    if (!isVisible || pending.length === 0) return null
    return (
        <ScrollView className="max-h-64 shrink-0 grow-0 border-b border-border">{rows}</ScrollView>
    )
}

interface RowProps {
    upload: UploadingFile
    onRetry: (id: string) => void
    onCancel: (id: string) => void
}

function statusOf({ status, loaded, size, errorMessage }: UploadingFile) {
    if (status === 'error') return errorMessage ? `Failed — ${errorMessage}` : 'Upload failed'
    if (status === 'pending') return 'Queued'
    return `${formatBytes(loaded)} of ${formatBytes(size)}`
}

function UploadRow({ upload, onRetry, onCancel }: RowProps) {
    const color = useThemeColor('muted-foreground')
    const isError = upload.status === 'error'
    const percent = Math.round(uploadProgress(upload) * 100)
    return (
        <View testID={`drive-upload-${upload.name}`} className="gap-1 px-4 py-2">
            <View className="flex-row items-center gap-2.5">
                <File size={20} color={color} />
                <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[13px] font-medium text-foreground">
                        {upload.name}
                    </Text>
                    <Text
                        numberOfLines={2}
                        className={
                            isError ? 'text-xs text-danger' : 'text-xs text-muted-foreground'
                        }
                    >
                        {statusOf(upload)}
                    </Text>
                </View>
                <RetryButton isVisible={isError} onPress={() => onRetry(upload.id)} />
                <RemoveButton
                    label={`${isError ? 'Dismiss failed' : 'Cancel'} upload of ${upload.name}`}
                    onPress={() => onCancel(upload.id)}
                />
            </View>
            <ProgressBar isVisible={!isError} name={upload.name} percent={percent} />
        </View>
    )
}

function RetryButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return (
        <Button variant="outline" size="sm" onPress={onPress}>
            <ButtonText>Try again</ButtonText>
        </Button>
    )
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
    const color = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            className={`items-center justify-center p-1 ${touchTarget}`}
            onPress={onPress}
        >
            <X size={16} color={color} />
        </Pressable>
    )
}

interface ProgressBarProps {
    isVisible: boolean
    name: string
    percent: number
}

function ProgressBar({ isVisible, name, percent }: ProgressBarProps) {
    if (!isVisible) return null
    return (
        <View
            accessibilityRole="progressbar"
            accessibilityLabel={`Uploading ${name}`}
            accessibilityValue={{ now: percent, min: 0, max: 100 }}
            className="h-1 overflow-hidden rounded-sm bg-muted"
        >
            <View className="h-full bg-primary" style={{ width: `${percent}%` }} />
        </View>
    )
}
