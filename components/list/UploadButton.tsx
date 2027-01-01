import { usePickFiles } from '@tinycld/core/client/file-viewer/use-pick-files'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Upload } from 'lucide-react-native'
import { useUploads } from '../../hooks/use-uploads'

export function UploadButton({ folder, isVisible }: { folder: string | null; isVisible: boolean }) {
    const pick = usePickUpload(folder)
    const color = useThemeColor('foreground')
    if (!isVisible) return null
    return (
        <Button variant="outline" size="sm" accessibilityLabel="Upload" onPress={pick}>
            <Upload size={16} color={color} />
            <ButtonText>Upload</ButtonText>
        </Button>
    )
}

/** Opens the choice of files and uploads them. Call it in the press itself: a browser opens a file input only then. */
export function usePickUpload(folder: string | null) {
    const { add } = useUploads(folder)
    const { pickFiles } = usePickFiles()
    return () => {
        pickFiles({ multiple: true })
            .then(picked => {
                if (picked.length > 0) add(picked)
            })
            .catch(error => {
                log.error('drive.upload', errorToString(error))
            })
    }
}
