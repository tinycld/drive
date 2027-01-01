import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useDeleteCount } from '../../hooks/use-delete-count'
import { useItemActions } from '../../hooks/use-item-actions'
import type { ActionItem } from '../../lib/action-item'

interface Props {
    items: ActionItem[]
    onClose: () => void
}

export function DeleteForeverDialog({ items, onClose }: Props) {
    const { deleteForever } = useItemActions()
    const message = useDeleteCount(items)
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title="Delete permanently"
            message={message}
            confirmLabel="Delete permanently"
            isDestructive
            onConfirm={() => {
                deleteForever(items)
                onClose()
            }}
        />
    )
}
