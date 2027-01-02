// Public: the dialogs of `useFileActions`: the folder of a copy or of a template, and the question before a trash

import { useFerrobase } from '@ferrobase/client/react'
import { notify } from '@tinycld/core/client/lib/notify'
import { useEffect, useState } from 'react'
import { FolderPickerDialog } from '../components/dialogs/FolderPickerDialog'
import { TrashDialog } from '../components/dialogs/TrashDialog'
import { useItemRights } from '../hooks/use-drive-rights'
import { useItemRecord } from '../hooks/use-item-record'
import { usePerson } from '../hooks/use-person'
import { type ActionItem, actionItemOf } from '../lib/action-item'
import { type FileAction, useFileActionStore } from '../stores/file-action-store'
import { type ItemCopy, useCopyItem } from './copy-item'
// The types of the events that this part emits: a peer that imports it has only what it imports
import type {} from './notify-events'

interface Props {
    /** The file of the page */
    itemId: string
    /** With the id of the copy. Not for a template: the page stays on its file */
    onCopied?: (itemId: string) => void
}

export function CopyToFolderDialog({ itemId, onCopied }: Props) {
    const action = useFileActionStore(s => s.action)
    const close = useFileActionStore(s => s.close)
    const { record } = useItemRecord(itemId)
    const copy = useCopyItem()
    // It is here, so that it lives longer than the dialog
    const start = (values: ItemCopy, isTemplate: boolean) => {
        close()
        copy.mutate(values, {
            onSuccess: made => {
                if (!isTemplate) {
                    onCopied?.(made.item)
                    return
                }
                notify.emit({
                    event: 'drive.template_saved',
                    title: 'Template saved',
                    body: made.name,
                    data: { name: made.name },
                })
            },
        })
    }

    // A question belongs to its page, and must not come back with the next one
    useEffect(() => close, [close])

    if (!record || action?.itemId !== itemId) return null
    const item = actionItemOf(record)
    if (action.kind === 'trash') {
        return <TrashQuestion item={item} onClose={close} onTrashed={action.onTrashed} />
    }
    return <CopyDialog item={item} action={action} onStart={start} onClose={close} />
}

function TrashQuestion({
    item,
    onClose,
    onTrashed,
}: {
    item: ActionItem
    onClose: () => void
    onTrashed?: () => void
}) {
    const { isTreeOwner } = useItemRights(item)
    const owner = usePerson(item.ownerId)
    return (
        <TrashDialog
            items={[item]}
            treeOwned={isTreeOwner ? [item.id] : []}
            ownerName={owner?.name}
            onClose={onClose}
            onTrashed={onTrashed}
        />
    )
}

function CopyDialog({
    item,
    action,
    onStart,
    onClose,
}: {
    item: ActionItem
    action: Extract<FileAction, { kind: 'copy' }>
    onStart: (values: ItemCopy, isTemplate: boolean) => void
    onClose: () => void
}) {
    const { userId } = useFerrobase()
    const isOwn = item.ownerId === userId
    // The folder of the file, if the person can surely write it. My Files can always take a copy
    const [selected, select] = useState(isOwn ? item.parent : null)
    const { name, isTemplate } = action
    const confirm = () => onStart({ item: item.id, name, parent: selected }, isTemplate)
    return (
        <FolderPickerDialog
            title={isTemplate ? `Save template “${name}” to` : `Copy “${item.name}” to`}
            confirmLabel={isTemplate ? 'Save template' : 'Copy here'}
            chooser={{ selected, select }}
            isOwnShown
            excluded={new Set()}
            onConfirm={confirm}
            onClose={onClose}
        />
    )
}
