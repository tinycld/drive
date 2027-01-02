// "Save to Drive" on each preview: a file of another package becomes a file of the person

import type { FilePreviewSource, PreviewAction } from '@tinycld/core/client/file-viewer/types'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { Save } from 'lucide-react-native'
import { useDriveLevel } from './use-drive-rights'

export function useSaveToDriveAction(): PreviewAction {
    // `useFerrobase` throws on a public page
    const userId = useDb()?.userId
    // A guest saves into a folder with an editor share: the dialog shows only those
    const { canChange: canWrite } = useDriveLevel()
    return {
        id: 'drive.save',
        icon: Save,
        label: 'Save to Drive',
        // With nobody signed in, as on a public page, there is no drive to save to
        isApplicable: ({ record }: FilePreviewSource) =>
            Boolean(userId) && canWrite && record?.collection !== 'drive/items',
        dialog: { load: () => import('../components/dialogs/SaveToDriveDialog') },
    }
}
