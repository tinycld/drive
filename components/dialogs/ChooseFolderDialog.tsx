import { useFerrobase } from '@ferrobase/client/react'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { HardDrive } from 'lucide-react-native'
import { useChooseFolder } from '../../hooks/use-choose-folder'
import type { ActionItem } from '../../lib/action-item'
import { PickerRow, PickerTree, SharedRoots } from './PickerTree'

interface Props {
    mode: 'move' | 'copy' | 'restore'
    item: ActionItem
    onClose: () => void
}

const TITLES = {
    move: (name: string) => `Move “${name}”`,
    copy: (name: string) => `Copy "${name}" to`,
    restore: () => 'Original location has been removed, select alternative location',
}
const CONFIRM = { move: 'Move here', copy: 'Copy here', restore: 'Restore here' }

export function ChooseFolderDialog({ mode, item, onClose }: Props) {
    const chooser = useChooseFolder(mode, item, onClose)
    const { userId } = useFerrobase()
    // My Files is the root of the items of the user. Another person's item stays in the tree of its owner
    const isOwn = item.ownerId === userId || mode === 'copy'
    return (
        <Dialog
            isOpen
            onClose={onClose}
            title={TITLES[mode](item.name)}
            size="md"
            testID="choose-folder-dialog"
        >
            <Dialog.Body contentClassName="pb-2">
                <PickerRow
                    isVisible={isOwn}
                    name="My Files"
                    icon={HardDrive}
                    isSelected={chooser.selected === null}
                    onPress={() => chooser.select(null)}
                />
                <OwnRoots isVisible={isOwn} excluded={item.id} chooser={chooser} />
                <SharedRoots isVisible={!isOwn} excluded={item.id} chooser={chooser} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton
                    label={CONFIRM[mode]}
                    onPress={chooser.confirm}
                    isDisabled={chooser.selected === undefined}
                />
            </Dialog.Footer>
        </Dialog>
    )
}

function OwnRoots({
    isVisible,
    ...tree
}: {
    isVisible: boolean
    excluded: string
    chooser: ReturnType<typeof useChooseFolder>
}) {
    if (!isVisible) return null
    return <PickerTree parent={null} depth={1} {...tree} />
}
