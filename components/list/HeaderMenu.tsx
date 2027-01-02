import { openHelp } from '@tinycld/core/client/lib/help/open-help'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { Ellipsis, FolderPlus, HelpCircle } from 'lucide-react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useItemDialogStore } from '../../stores/item-dialog-store'
import { RenameFolderMenuItem } from './RenameFolderButton'
import { SortItems } from './ViewControls'

/** The controls of the header of a phone that have no place in its row. */
export function HeaderMenu({ page }: { page: DrivePage }) {
    const color = useThemeColor('foreground')
    return (
        <Menu
            trigger={
                <Button variant="ghost" size="icon" accessibilityLabel="Folder options">
                    <Ellipsis size={20} color={color} />
                </Button>
            }
            placement="bottom-end"
            title="Folder options"
        >
            <NewFolderItem folder={page.folder} isVisible={page.canUpload} />
            <RenameFolderMenuItem folder={page.folder} />
            <Menu.Section label="View">
                <Menu.CheckboxItem
                    label="List view"
                    isChecked={page.view.mode === 'list'}
                    onToggle={() => page.view.setMode('list')}
                />
                <Menu.CheckboxItem
                    label="Grid view"
                    isChecked={page.view.mode === 'grid'}
                    onToggle={() => page.view.setMode('grid')}
                />
            </Menu.Section>
            <Menu.Section label="Sort by">
                <SortItems page={page} />
            </Menu.Section>
            <Menu.Separator />
            <Menu.Item
                label="Help"
                icon={HelpCircle}
                onSelect={() => openHelp('drive:getting-started')}
            />
        </Menu>
    )
}

function NewFolderItem({ folder, isVisible }: { folder: string | null; isVisible: boolean }) {
    const open = useItemDialogStore(s => s.open)
    if (!isVisible) return null
    return (
        <Menu.Item
            label="New folder"
            icon={FolderPlus}
            onSelect={() => open({ kind: 'new-folder', parent: folder })}
        />
    )
}
