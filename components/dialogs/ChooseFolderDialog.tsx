import { Dialog } from '@tinycld/core/client/ui/dialog'
import { HardDrive } from 'lucide-react-native'
import { useChooseFolder } from '../../hooks/use-choose-folder'
import type { ActionItem } from '../../lib/action-item'
import { PickerRow, PickerTree, SharedRoots } from './PickerTree'

interface Props {
    mode: 'move' | 'copy' | 'restore'
    items: ActionItem[]
    onClose: () => void
}

const TITLES = {
    move: (what: string) => `Move ${what}`,
    copy: (what: string) => `Copy ${what} to`,
    restore: () => 'Original location has been removed, select alternative location',
}
const CONFIRM = { move: 'Move here', copy: 'Copy here', restore: 'Restore here' }

export function ChooseFolderDialog({ mode, items, onClose }: Props) {
    const chooser = useChooseFolder(mode, items, onClose)
    // My Files is the root of the items of the user. Another person's item stays in the tree of its owner
    const isOwn = chooser.isOwn || mode === 'copy'
    const what = items.length === 1 ? `“${items[0]?.name}”` : `${items.length} items`
    const excluded = new Set(items.map(item => item.id))
    return (
        <Dialog
            isOpen
            onClose={onClose}
            title={TITLES[mode](what)}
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
                <OwnRoots isVisible={isOwn} excluded={excluded} chooser={chooser} />
                <SharedRoots excluded={excluded} chooser={chooser} />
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
    excluded: ReadonlySet<string>
    chooser: ReturnType<typeof useChooseFolder>
}) {
    if (!isVisible) return null
    return <PickerTree parent={null} depth={1} {...tree} />
}
