import { Menu } from '@tinycld/core/client/ui/menu'
import {
    Copy,
    CopyPlus,
    Download,
    FolderInput,
    FolderOpen,
    LogOut,
    Pencil,
    RotateCcw,
    Star,
    StarOff,
    Trash2,
    Upload,
    UserPlus,
} from 'lucide-react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useItemRights } from '../../hooks/use-drive-rights'
import { useItemActions } from '../../hooks/use-item-actions'
import type { DriveItem } from '../../hooks/use-items'
import { usePerson } from '../../hooks/use-person'
import { usePlaceItem } from '../../hooks/use-place-item'
import { useTrashedFolder } from '../../hooks/use-trashed-folder'
import { useUploadVersion } from '../../hooks/use-upload-version'
import { useItemDialogStore } from '../../stores/item-dialog-store'
import { ExportRows } from './ExportRows'
import { FileRows } from './FileRows'
import { InfoRow } from './InfoRow'

interface Props {
    item: DriveItem
    page: DrivePage
}

/** The rows of the menu of an item. It mounts when the menu opens. */
export function ItemMenuRows({ item, page }: Props) {
    if (page.isTrash) return <TrashRows item={item} />
    return <ListedRows item={item} page={page} />
}

function ListedRows({ item, page }: Props) {
    const rights = useItemRights(item)
    const actions = useItemActions()
    const { copy } = usePlaceItem()
    const openDialog = useItemDialogStore(s => s.open)
    const isStarred = page.marks.stateByItem.get(item.id)?.is_starred ?? false
    const owner = usePerson(item.ownerId)
    const uploadVersion = useUploadVersion()
    return (
        <>
            <OpenRow isVisible={item.isFolder} onSelect={() => page.open(item.id)} />
            <FileRows item={item} />
            <Menu.Item label="Download" icon={Download} onSelect={() => actions.download(item)} />
            <ExportRows item={item} onExport={actions.exportTo} />
            <InfoRow itemId={item.id} />
            <Menu.Separator />
            <ShareRow
                isVisible={rights.isOwn || rights.isTreeOwner}
                onSelect={() => openDialog({ kind: 'share', item })}
            />
            <StarRow
                isVisible={rights.canWrite}
                isStarred={isStarred}
                onSelect={() => page.toggleStar(item.id)}
            />
            <EditRows
                isVisible={rights.canEdit}
                onRename={() => openDialog({ kind: 'rename', item })}
                onMove={() => openDialog({ kind: 'move', items: [item] })}
            />
            <UploadVersionRow
                isVisible={rights.canEdit && !item.isFolder}
                onSelect={() => uploadVersion(item.id)}
            />
            <CopyRows
                isVisible={rights.canWrite && !item.isFolder}
                onCopy={() =>
                    copy({
                        items: [item],
                        parent: rights.canWriteParent ? item.parent || null : null,
                    })
                }
                onCopyTo={() => openDialog({ kind: 'copy', items: [item] })}
            />
            <TrashRow
                isVisible={rights.canEdit}
                onSelect={() =>
                    actions.trash([item], {
                        treeOwned: new Set(rights.isTreeOwner ? [item.id] : []),
                        ownerName: owner?.name,
                    })
                }
            />
            <LeaveRow
                shareId={rights.ownShare}
                onSelect={shareId =>
                    openDialog({ kind: 'leave', items: [item], shareIds: [shareId] })
                }
            />
        </>
    )
}

function OpenRow({ isVisible, onSelect }: { isVisible: boolean; onSelect: () => void }) {
    if (!isVisible) return null
    return <Menu.Item label="Open" icon={FolderOpen} onSelect={onSelect} />
}

function ShareRow({ isVisible, onSelect }: { isVisible: boolean; onSelect: () => void }) {
    if (!isVisible) return null
    return <Menu.Item label="Share" icon={UserPlus} onSelect={onSelect} />
}

interface StarRowProps {
    isVisible: boolean
    isStarred: boolean
    onSelect: () => void
}

function StarRow({ isVisible, isStarred, onSelect }: StarRowProps) {
    if (!isVisible) return null
    return (
        <Menu.Item
            label={isStarred ? 'Remove star' : 'Add star'}
            icon={isStarred ? StarOff : Star}
            onSelect={onSelect}
        />
    )
}

interface EditRowsProps {
    isVisible: boolean
    onRename: () => void
    onMove: () => void
}

function EditRows({ isVisible, onRename, onMove }: EditRowsProps) {
    if (!isVisible) return null
    return (
        <>
            <Menu.Item label="Rename" icon={Pencil} onSelect={onRename} />
            <Menu.Item label="Move" icon={FolderInput} onSelect={onMove} />
        </>
    )
}

interface CopyRowsProps {
    isVisible: boolean
    onCopy: () => void
    onCopyTo: () => void
}

function UploadVersionRow({ isVisible, onSelect }: { isVisible: boolean; onSelect: () => void }) {
    if (!isVisible) return null
    return <Menu.Item label="Upload new version" icon={Upload} onSelect={onSelect} />
}

function CopyRows({ isVisible, onCopy, onCopyTo }: CopyRowsProps) {
    if (!isVisible) return null
    return (
        <>
            <Menu.Item label="Make a copy" icon={CopyPlus} onSelect={onCopy} />
            <Menu.Item label="Copy to folder" icon={Copy} onSelect={onCopyTo} />
        </>
    )
}

function TrashRow({ isVisible, onSelect }: { isVisible: boolean; onSelect: () => void }) {
    if (!isVisible) return null
    return (
        <>
            <Menu.Separator />
            <Menu.Item label="Move to trash" icon={Trash2} onSelect={onSelect} />
        </>
    )
}

function LeaveRow({ shareId, onSelect }: { shareId?: string; onSelect: (id: string) => void }) {
    if (!shareId) return null
    return (
        <Menu.Item label="Remove from my files" icon={LogOut} onSelect={() => onSelect(shareId)} />
    )
}

// The trash lists own items only
function TrashRows({ item }: { item: DriveItem }) {
    const rights = useItemRights(item)
    const actions = useItemActions()
    const openDialog = useItemDialogStore(s => s.open)
    const isFolderGone = useTrashedFolder(item.parent || null)
    if (!rights.canWrite) return <InfoRow itemId={item.id} />
    const restore = () => {
        if (isFolderGone) openDialog({ kind: 'restore', items: [item] })
        else actions.restore([item.id])
    }
    return (
        <>
            <Menu.Item
                label={isFolderGone ? 'Restore to...' : 'Restore'}
                icon={RotateCcw}
                onSelect={restore}
            />
            <InfoRow itemId={item.id} />
            <Menu.Separator />
            <Menu.Item
                label="Delete permanently"
                icon={Trash2}
                isDestructive
                onSelect={() => openDialog({ kind: 'delete', items: [item] })}
            />
        </>
    )
}
