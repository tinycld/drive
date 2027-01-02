// Public: the share dialog of drive for the file of another package

import { ShareDialog as ItemShareDialog } from '../components/share/ShareDialog'
import { useItemRecord } from '../hooks/use-item-record'
import { actionItemOf } from '../lib/action-item'

interface Props {
    itemId: string
    isOpen: boolean
    onClose: () => void
}

export function ShareDialog({ itemId, isOpen, onClose }: Props) {
    const { record } = useItemRecord(isOpen ? itemId : null)
    if (!isOpen || !record) return null
    return <ItemShareDialog item={actionItemOf(record)} onClose={onClose} />
}
