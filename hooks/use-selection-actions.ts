import {
    Copy,
    CopyPlus,
    Download,
    FolderInput,
    LogOut,
    type LucideIcon,
    Pencil,
    RotateCcw,
    Star,
    StarOff,
    Trash2,
    UserPlus,
} from 'lucide-react-native'
import { useItemDialogStore } from '../stores/item-dialog-store'
import type { DrivePage } from './use-drive-page'
import { useItemActions } from './use-item-actions'
import { usePerson } from './use-person'
import { usePlaceItem } from './use-place-item'
import type { Selection } from './use-selection'
import { useSelectionRights } from './use-selection-rights'
import { useAnyTrashedFolder } from './use-trashed-folder'

export type ActionName =
    | 'rename'
    | 'share'
    | 'star'
    | 'download'
    | 'move'
    | 'copy'
    | 'copyTo'
    | 'trash'
    | 'leave'
    | 'restore'
    | 'delete'

export interface SelectionAction {
    name: ActionName
    label: string
    icon: LucideIcon
    isAllowed: boolean
    run: () => void
}

/** The actions that fit all selected items, for the bar and for the keys. */
export function useSelectionActions(page: DrivePage, { items }: Selection) {
    const rights = useSelectionRights(items)
    const actions = useItemActions()
    const { copy } = usePlaceItem()
    const open = useItemDialogStore(s => s.open)
    const one = items.length === 1 ? items[0] : undefined
    const owner = usePerson(one?.ownerId ?? '')
    // Only the trash restores
    const isFolderGone = useAnyTrashedFolder(
        page.isTrash ? items.map(item => item.parent || null) : []
    )
    const ids = items.map(item => item.id)
    const isStarred = items.every(item => page.marks.stateByItem.get(item.id)?.is_starred)
    const onlyFiles = items.every(item => !item.isFolder)
    const isListed = !page.isTrash

    const restore = () => {
        // One folder for all: a part of the items cannot go back where it was
        if (isFolderGone) open({ kind: 'restore', items })
        else actions.restore(items)
    }
    const makeCopies = () => {
        // Only the folder of the page is sure to take the copy. My Files takes each one
        const isHere = (parent: string | null | undefined) =>
            page.canUpload && (parent || null) === page.folder
        for (const item of items) {
            copy({ items: [item], parent: isHere(item.parent) ? page.folder : null })
        }
    }

    const all: SelectionAction[] = [
        {
            name: 'rename',
            label: 'Rename',
            icon: Pencil,
            isAllowed: isListed && Boolean(one) && rights.canEdit,
            run: () => one && open({ kind: 'rename', item: one }),
        },
        {
            name: 'share',
            label: 'Share',
            icon: UserPlus,
            isAllowed: isListed && Boolean(one) && rights.isTreeOwner,
            run: () => one && open({ kind: 'share', item: one }),
        },
        {
            name: 'star',
            label: isStarred ? 'Remove star' : 'Add star',
            icon: isStarred ? StarOff : Star,
            isAllowed: isListed && rights.canWrite,
            run: () => page.setStar(ids, !isStarred),
        },
        {
            name: 'download',
            label: 'Download',
            icon: Download,
            isAllowed: isListed && items.every(item => item.isFolder || Boolean(item.file)),
            run: () => void actions.downloadAll(items),
        },
        {
            name: 'move',
            label: 'Move',
            icon: FolderInput,
            isAllowed: isListed && rights.canEdit,
            run: () => open({ kind: 'move', items }),
        },
        {
            name: 'copy',
            label: 'Make a copy',
            icon: CopyPlus,
            isAllowed: isListed && rights.canWrite && onlyFiles,
            run: makeCopies,
        },
        {
            name: 'copyTo',
            label: 'Copy to folder',
            icon: Copy,
            isAllowed: isListed && rights.canWrite && onlyFiles,
            run: () => open({ kind: 'copy', items }),
        },
        {
            name: 'trash',
            label: 'Move to trash',
            icon: Trash2,
            isAllowed: isListed && rights.canEdit,
            run: () =>
                actions.trash(items, { treeOwned: rights.treeOwned, ownerName: owner?.name }),
        },
        {
            name: 'leave',
            label: 'Remove from my files',
            icon: LogOut,
            isAllowed: isListed && rights.shareIds !== null,
            run: () => rights.shareIds && open({ kind: 'leave', items, shareIds: rights.shareIds }),
        },
        {
            name: 'restore',
            label: isFolderGone ? 'Restore to...' : 'Restore',
            icon: RotateCcw,
            isAllowed: page.isTrash && rights.canWrite,
            run: restore,
        },
        {
            name: 'delete',
            label: 'Delete permanently',
            icon: Trash2,
            isAllowed: page.isTrash && rights.canWrite,
            run: () => open({ kind: 'delete', items }),
        },
    ]
    return items.length === 0 ? [] : all.filter(action => action.isAllowed)
}
