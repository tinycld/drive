import { useUploadStore } from '@tinycld/core/client/file-viewer/upload-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { ActivityIndicator, Text, View } from 'react-native'

const filesOf = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`
const uploadsOf = (count: number) => `${count} ${count === 1 ? 'upload' : 'uploads'}`

/** Below each page of drive, so that an upload shows also after the user left its folder. */
export function UploadStatusBar() {
    const color = useThemeColor('primary')
    const active = useUploadStore(
        s => s.uploadingFiles.filter(f => f.status !== 'error' && f.status !== 'done').length
    )
    const failed = useUploadStore(s => s.uploadingFiles.filter(f => f.status === 'error').length)
    if (active === 0 && failed === 0) return null
    const label = active > 0 ? `Uploading ${filesOf(active)}...` : `${uploadsOf(failed)} failed`
    return (
        <View className="flex-row items-center gap-2 border-t border-border bg-background px-4 py-2.5">
            <Spinner isVisible={active > 0} color={color} />
            <Text className="text-[13px] text-foreground">{label}</Text>
        </View>
    )
}

function Spinner({ isVisible, color }: { isVisible: boolean; color: string }) {
    if (!isVisible) return null
    return <ActivityIndicator size="small" color={color} />
}
