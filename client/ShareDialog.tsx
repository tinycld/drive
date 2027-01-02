// Public: the share dialog of drive for the file of another package

import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { useEffect } from 'react'
import { ShareDialog as ItemShareDialog } from '../components/share/ShareDialog'
import { useItemRecord } from '../hooks/use-item-record'
import { actionItemOf } from '../lib/action-item'

interface Props {
    itemId: string
    isOpen: boolean
    onClose: () => void
}

export function ShareDialog({ itemId, isOpen, onClose }: Props) {
    const { record, isGone } = useItemRecord(isOpen ? itemId : null)
    useEffect(() => {
        if (!isOpen || !isGone) return
        useToastStore
            .getState()
            .addToast({ title: 'This file does not exist.', variant: 'error', duration: 8000 })
        onClose()
    }, [isOpen, isGone, onClose])
    if (!isOpen || !record) return null
    return <ItemShareDialog item={actionItemOf(record)} onClose={onClose} />
}
