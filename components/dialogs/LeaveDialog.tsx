import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useItemActions } from '../../hooks/use-item-actions'
import type { ActionItem } from '../../lib/action-item'

interface Props {
    item: ActionItem
    shareId: string
    onClose: () => void
}

export function LeaveDialog({ item, shareId, onClose }: Props) {
    const { leave } = useItemActions()
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title="Remove from my files"
            message={`You lose your access to ${item.name}. Only its owner can share it with you again.`}
            confirmLabel="Remove"
            isDestructive
            onConfirm={() => {
                leave(shareId)
                onClose()
            }}
        />
    )
}
