import {
    SidebarActionButton,
    SidebarDivider,
    SidebarItem,
    SidebarNav,
} from '@tinycld/core/client/components/sidebar-primitives'
import { openHelp, openHelpPackage } from '@tinycld/core/client/lib/help/open-help'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { Menu } from '@tinycld/core/client/ui/menu'
import {
    Clock,
    FolderPlus,
    HardDrive,
    HelpCircle,
    Laptop,
    type LucideIcon,
    Plus,
    Star,
    Trash2,
    Upload,
    UserPlus,
} from 'lucide-react-native'
import { useDriveRights } from '../hooks/use-drive-rights'
import { openSection, SECTION_TITLES, type Section, sectionHref } from '../lib/drive-hrefs'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { useItemDialogStore } from '../stores/item-dialog-store'
import { DriveStorageLine } from './DriveStorageLine'
import { DropView } from './dnd/DropView'
import { FolderTree } from './FolderTree'
import { usePickUpload } from './list/UploadButton'

/** The folder of the address, or null. The menu "New" puts into it. */
function useShownFolder() {
    const { pathname } = useUrl()
    const start = `${sectionHref('files')}/folder/`
    return pathname.startsWith(start) ? pathname.slice(start.length) : null
}

export function DriveSidebar() {
    const folder = useShownFolder()
    const { canWriteFolder } = useDriveRights(folder)
    return (
        <SidebarNav>
            <NewMenu folder={folder} isVisible={canWriteFolder} />
            <DropView folder={{ folder: null, above: [] }}>
                <SectionItem section="files" icon={HardDrive} />
            </DropView>
            <FolderTree parent={null} depth={0} />
            <SidebarDivider />
            <SectionItem section="shared" icon={UserPlus} />
            <SectionItem section="recent" icon={Clock} />
            <SectionItem section="starred" icon={Star} />
            <SidebarDivider />
            <SectionItem section="trash" icon={Trash2} />
            <SidebarDivider />
            <SidebarItem
                label="Connect a device"
                icon={Laptop}
                closesDrawer
                onPress={() => openHelp('drive:webdav')}
            />
            <SidebarItem
                label="Help"
                icon={HelpCircle}
                closesDrawer
                onPress={() => openHelpPackage('drive')}
            />
            <DriveStorageLine />
        </SidebarNav>
    )
}

function NewMenu({ folder, isVisible }: { folder: string | null; isVisible: boolean }) {
    const upload = usePickUpload(folder)
    const openDialog = useItemDialogStore(s => s.open)
    if (!isVisible) return null
    return (
        <Menu
            trigger={<SidebarActionButton label="New" icon={Plus} />}
            placement="bottom-start"
            presentation="popover"
            title="New"
        >
            <Menu.Item
                label="New folder"
                icon={FolderPlus}
                onSelect={() => openDialog({ kind: 'new-folder', parent: folder })}
            />
            <Menu.Item label="Upload" icon={Upload} onSelect={upload} />
        </Menu>
    )
}

function SectionItem({ section, icon }: { section: Section; icon: LucideIcon }) {
    const { pathname } = useUrl()
    const setSearchQuery = useDriveUIStore(s => s.setSearchQuery)
    const home = sectionHref(section)
    return (
        <SidebarItem
            label={SECTION_TITLES[section]}
            icon={icon}
            isActive={pathname === home}
            closesDrawer
            onPress={() => {
                setSearchQuery('')
                openSection(section)
            }}
        />
    )
}
