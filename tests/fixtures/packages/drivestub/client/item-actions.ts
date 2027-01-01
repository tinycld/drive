import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { DriveItemActions } from '@tinycld/drive/client/item-actions'
import { ExternalLink } from 'lucide-react-native'

const actions: DriveItemActions = [
    {
        id: 'drivestub.open',
        icon: ExternalLink,
        label: 'Open in Stub',
        isOpener: true,
        isApplicable: file => file.mimeType === 'application/x-drivestub',
        onPress: file => {
            useToastStore.getState().addToast({
                title: `The stub opened ${file.name}`,
                variant: 'info',
                duration: 10_000,
            })
        },
    },
]
export default actions
