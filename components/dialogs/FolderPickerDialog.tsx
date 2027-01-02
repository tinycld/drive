import { Dialog } from '@tinycld/core/client/ui/dialog'
import { HardDrive } from 'lucide-react-native'
import { Text } from 'react-native'
import { type FolderChoice, PickerRow, PickerTree, SharedRoots } from './PickerTree'

interface Props {
    title: string
    confirmLabel: string
    chooser: FolderChoice
    /** My Files is the root of the items of the user. Another person's item stays in the tree of its owner */
    isOwnShown: boolean
    /** The folders that cannot be chosen */
    excluded: ReadonlySet<string>
    onConfirm: () => void
    onClose: () => void
    isPending?: boolean
    /** What the action does now, such as the progress of a save */
    status?: string
}

/** A folder of drive, for each action that puts something into one. */
export function FolderPickerDialog({
    title,
    confirmLabel,
    chooser,
    isOwnShown,
    excluded,
    onConfirm,
    onClose,
    isPending = false,
    status,
}: Props) {
    return (
        <Dialog isOpen onClose={onClose} title={title} size="md" testID="choose-folder-dialog">
            <Dialog.Body contentClassName="pb-2">
                <PickerRow
                    isVisible={isOwnShown}
                    name="My Files"
                    icon={HardDrive}
                    isSelected={chooser.selected === null}
                    onPress={() => chooser.select(null)}
                />
                <OwnRoots isVisible={isOwnShown} excluded={excluded} chooser={chooser} />
                <SharedRoots excluded={excluded} chooser={chooser} />
                <Status text={status} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton
                    label={confirmLabel}
                    onPress={onConfirm}
                    isDisabled={isPending || chooser.selected === undefined}
                />
            </Dialog.Footer>
        </Dialog>
    )
}

function Status({ text }: { text?: string }) {
    if (!text) return null
    return <Text className="px-3 py-2 text-sm text-muted-foreground">{text}</Text>
}

function OwnRoots({
    isVisible,
    ...tree
}: {
    isVisible: boolean
    excluded: ReadonlySet<string>
    chooser: FolderChoice
}) {
    if (!isVisible) return null
    return <PickerTree parent={null} depth={1} {...tree} />
}
