import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { DriveItemActions } from '@tinycld/drive/client/item-actions'
import { ExternalLink } from 'lucide-react-native'

// A file with such a name stands for a package with a defect
const actions: DriveItemActions = [
    {
        id: 'drivestub.check',
        icon: ExternalLink,
        label: 'Check in Stub',
        isApplicable: file => {
            if (file.name.startsWith('throws-check')) throw new Error('the stub cannot check')
            return false
        },
        onPress: () => undefined,
    },
    {
        id: 'drivestub.open',
        icon: ExternalLink,
        label: 'Open in Stub',
        isOpener: true,
        isApplicable: file => file.mimeType === 'application/x-drivestub',
        onPress: file => {
            if (file.name.startsWith('throws-open')) throw new Error('the stub cannot open')
            useToastStore.getState().addToast({
                title: `The stub opened ${file.name}`,
                variant: 'info',
                duration: 10_000,
            })
        },
    },
]
export default actions
