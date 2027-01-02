import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import { FormErrorSummary, TextInput } from '@tinycld/core/client/ui/form'
import { useRenameForm } from '../../hooks/use-rename-form'
import type { ActionItem } from '../../lib/action-item'

export function RenameDialog({ item, onClose }: { item: ActionItem; onClose: () => void }) {
    const { control, errors, isSaving, save } = useRenameForm(item, onClose)
    // A refusal shows in the form, so the form stays until the answer
    const close = () => {
        if (!isSaving) onClose()
    }
    return (
        <Dialog isOpen onClose={close} title="Rename">
            <Dialog.Body>
                <FormErrorSummary errors={errors} isEnabled={Boolean(errors.root)} />
                <TextInput
                    control={control}
                    name="name"
                    label="Name"
                    testID="drive-name-prompt-input"
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={save}
                />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} isDisabled={isSaving} />
                <Dialog.ActionButton
                    label="Rename"
                    onPress={save}
                    isDisabled={isSaving}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                />
            </Dialog.Footer>
        </Dialog>
    )
}
