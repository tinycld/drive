import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import { FormErrorSummary, TextInput } from '@tinycld/core/client/ui/form'
import { useNewFolderForm } from '../../hooks/use-new-folder-form'

interface Props {
    parent: string | null
    onClose: () => void
}

export function NewFolderDialog({ parent, onClose }: Props) {
    const { control, errors, isBusy, submit } = useNewFolderForm(parent, onClose)
    return (
        <Dialog isOpen onClose={onClose} title="New folder">
            <Dialog.Body>
                <FormErrorSummary errors={errors} isEnabled={Boolean(errors.root)} />
                <TextInput
                    control={control}
                    name="name"
                    label="Name"
                    placeholder="Untitled folder"
                    testID="drive-name-prompt-input"
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={submit}
                />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton
                    label="Create"
                    onPress={submit}
                    isDisabled={isBusy}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                />
            </Dialog.Footer>
        </Dialog>
    )
}
