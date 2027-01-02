import { useChooseFolder } from '../../hooks/use-choose-folder'
import type { ActionItem } from '../../lib/action-item'
import { FolderPickerDialog } from './FolderPickerDialog'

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
    const what = items.length === 1 ? `“${items[0]?.name}”` : `${items.length} items`
    const moved = new Set(items.map(item => item.id))
    return (
        <FolderPickerDialog
            title={TITLES[mode](what)}
            confirmLabel={CONFIRM[mode]}
            chooser={chooser}
            isOwnShown={chooser.isOwn || mode === 'copy'}
            excluded={moved}
            onConfirm={chooser.confirm}
            onClose={onClose}
        />
    )
}
