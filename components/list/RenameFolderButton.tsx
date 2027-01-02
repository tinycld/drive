import { usePackage } from '@ferrobase/client/react'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { Button } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { Pencil } from 'lucide-react-native'
import { useItemRights } from '../../hooks/use-drive-rights'
import type { ActionItem } from '../../lib/action-item'
import schema from '../../schema'
import { useItemDialogStore } from '../../stores/item-dialog-store'

function useFolderItem(folder: string | null): ActionItem | null {
    const items = usePackage('drive').collection(schema.items)
    const { record } = useRecord(items, folder)
    if (!record) return null
    return {
        id: record.id,
        name: record.name,
        isFolder: true,
        parent: record.parent,
        ownerId: record.owner,
        file: record.file,
        mimeType: record.mime_type,
        size: record.size,
    }
}

/** Renames the open folder, which has no row on its own page. */
export function RenameFolderButton({ folder }: { folder: string | null }) {
    const item = useFolderItem(folder)
    if (!item) return null
    return <Rename item={item} />
}

/** The same, as a row of the menu of a phone. */
export function RenameFolderMenuItem({ folder }: { folder: string | null }) {
    const item = useFolderItem(folder)
    if (!item) return null
    return <RenameRow item={item} />
}

function RenameRow({ item }: { item: ActionItem }) {
    const { canEdit } = useItemRights(item)
    const open = useItemDialogStore(s => s.open)
    if (!canEdit) return null
    return (
        <Menu.Item
            label="Rename folder"
            icon={Pencil}
            onSelect={() => open({ kind: 'rename', item })}
        />
    )
}

function Rename({ item }: { item: ActionItem }) {
    const { canEdit } = useItemRights(item)
    const open = useItemDialogStore(s => s.open)
    const color = useThemeColor('muted-foreground')
    if (!canEdit) return null
    return (
        <Button
            variant="ghost"
            size="icon"
            accessibilityLabel="Rename folder"
            onPress={() => open({ kind: 'rename', item })}
        >
            <Pencil size={16} color={color} />
        </Button>
    )
}
