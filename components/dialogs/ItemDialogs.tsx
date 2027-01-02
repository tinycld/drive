import { useItemDialogStore } from '../../stores/item-dialog-store'
import { ShareDialog } from '../share/ShareDialog'
import { ChooseFolderDialog } from './ChooseFolderDialog'
import { DeleteForeverDialog } from './DeleteForeverDialog'
import { LeaveDialog } from './LeaveDialog'
import { NewFolderDialog } from './NewFolderDialog'
import { NewFromTemplateDialog } from './NewFromTemplateDialog'
import { RenameDialog } from './RenameDialog'
import { TrashDialog } from './TrashDialog'

/** The dialog of an action, one at a time. It is here one time, so a menu can close before it shows. */
export function ItemDialogs() {
    const dialog = useItemDialogStore(s => s.dialog)
    const opened = useItemDialogStore(s => s.opened)
    const close = useItemDialogStore(s => s.close)
    if (dialog === null) return null
    if (dialog.kind === 'new-folder') {
        return <NewFolderDialog key={opened} parent={dialog.parent} onClose={close} />
    }
    if (dialog.kind === 'template') {
        const { documentKind, parent } = dialog
        return (
            <NewFromTemplateDialog
                key={opened}
                documentKind={documentKind}
                parent={parent}
                onClose={close}
            />
        )
    }
    if (dialog.kind === 'rename') {
        return <RenameDialog key={opened} item={dialog.item} onClose={close} />
    }
    if (dialog.kind === 'delete') {
        return <DeleteForeverDialog key={opened} items={dialog.items} onClose={close} />
    }
    if (dialog.kind === 'share') {
        return <ShareDialog key={opened} item={dialog.item} onClose={close} />
    }
    if (dialog.kind === 'trash') {
        const { items, treeOwned, ownerName } = dialog
        return (
            <TrashDialog
                key={opened}
                items={items}
                treeOwned={treeOwned}
                ownerName={ownerName}
                onClose={close}
            />
        )
    }
    if (dialog.kind === 'leave') {
        const { items, shareIds } = dialog
        return <LeaveDialog key={opened} items={items} shareIds={shareIds} onClose={close} />
    }
    return (
        <ChooseFolderDialog key={opened} mode={dialog.kind} items={dialog.items} onClose={close} />
    )
}
