import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useItemActions } from '../../hooks/use-item-actions'
import type { ActionItem } from '../../lib/action-item'
import { lostText } from '../../lib/trash-texts'

interface Props {
    items: ActionItem[]
    /** The items of other people that the person can restore. */
    treeOwned: string[]
    ownerName?: string
    onClose: () => void
    onTrashed?: () => void
}

/** Asks before a move to the trash that the person cannot take back. */
export function TrashDialog({ items, treeOwned, ownerName, onClose, onTrashed }: Props) {
    const { trashNow, planOf } = useItemActions()
    const { lost } = planOf(items, new Set(treeOwned))
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title="Move to trash"
            message={lostText(lost, items.length, ownerName)}
            confirmLabel="Move to trash"
            isDestructive
            onConfirm={() => {
                trashNow(items, { treeOwned: new Set(treeOwned), ownerName, onTrashed })
                onClose()
            }}
        />
    )
}
