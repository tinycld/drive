import type { PreviewActionDialogProps } from '@tinycld/core/client/file-viewer/types'
import { useState } from 'react'
import { useDriveLevel } from '../../hooks/use-drive-rights'
import { useSaveToDrive } from '../../hooks/use-save-to-drive'
import { FolderPickerDialog } from './FolderPickerDialog'

/** The choice of the folder for "Save to Drive". */
export default function SaveToDriveDialog({ file, onClose }: PreviewActionDialogProps) {
    // My Files can always take the file. A guest has none, and chooses a folder
    const { isGuest } = useDriveLevel()
    const [selected, select] = useState<string | null | undefined>(isGuest ? undefined : null)
    const confirm = () => {
        if (selected !== undefined) save(selected)
    }
    const { save, isSaving, percent, cancel } = useSaveToDrive(file, onClose)
    const close = () => {
        cancel()
        onClose()
    }
    const progress = percent === null ? 'Saving…' : `Saving… ${percent}%`
    return (
        <FolderPickerDialog
            title={`Save “${file.displayName}” to Drive`}
            confirmLabel="Save here"
            chooser={{ selected, select }}
            isOwnShown={!isGuest}
            excluded={new Set()}
            onConfirm={confirm}
            onClose={close}
            isPending={isSaving}
            status={isSaving ? progress : undefined}
        />
    )
}
