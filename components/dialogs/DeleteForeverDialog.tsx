import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useDeleteCount } from '../../hooks/use-delete-count'
import { useItemActions } from '../../hooks/use-item-actions'
import type { ActionItem } from '../../lib/action-item'

export function DeleteForeverDialog({ item, onClose }: { item: ActionItem; onClose: () => void }) {
    const { deleteForever } = useItemActions()
    const message = useDeleteCount(item)
    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            title="Delete permanently"
            message={message}
            confirmLabel="Delete permanently"
            isDestructive
            onConfirm={() => {
                deleteForever(item)
                onClose()
            }}
        />
    )
}
