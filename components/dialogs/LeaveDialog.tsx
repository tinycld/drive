import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useItemActions } from '../../hooks/use-item-actions'
import type { ActionItem } from '../../lib/action-item'

interface Props {
    items: ActionItem[]
    shareIds: string[]
    onClose: () => void
}

export function LeaveDialog({ items, shareIds, onClose }: Props) {
    const { leave } = useItemActions()
    const name = items.length === 1 ? items[0]?.name : `${items.length} items`
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title="Remove from my files"
            message={`You lose your access to ${name}. Only its owner can share it with you again.`}
            confirmLabel="Remove"
            isDestructive
            onConfirm={() => {
                leave(shareIds)
                onClose()
            }}
        />
    )
}
