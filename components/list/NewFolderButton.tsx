import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { FolderPlus } from 'lucide-react-native'
import { useItemDialogStore } from '../../stores/item-dialog-store'

export function NewFolderButton({
    folder,
    isVisible,
}: {
    folder: string | null
    isVisible: boolean
}) {
    const open = useItemDialogStore(s => s.open)
    const isPhone = useBreakpoint() === 'mobile'
    const color = useThemeColor('foreground')
    if (!isVisible) return null
    return (
        <Button
            variant="outline"
            size="sm"
            accessibilityLabel="New folder"
            onPress={() => open({ kind: 'new-folder', parent: folder })}
        >
            <FolderPlus size={16} color={color} />
            <ButtonLabel isVisible={!isPhone} />
        </Button>
    )
}

// A phone has no room for the word
function ButtonLabel({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <ButtonText>New folder</ButtonText>
}
