import {
    SidebarActionButton,
    SidebarDivider,
    SidebarItem,
    SidebarNav,
} from '@tinycld/core/client/components/sidebar-primitives'
import { openHelp, openHelpPackage } from '@tinycld/core/client/lib/help/open-help'
import { useMutation } from '@tinycld/core/client/lib/mutations'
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
import { useNewDocumentCall } from '../client/create-item'
import { useDriveRights } from '../hooks/use-drive-rights'
import { useHasOwnFiles } from '../hooks/use-has-own-files'
import { useOpenMade } from '../hooks/use-open-made'
import { openSection, SECTION_TITLES, type Section, sectionHref } from '../lib/drive-hrefs'
import type { PeerKind } from '../lib/peer-actions'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { useItemDialogStore } from '../stores/item-dialog-store'
import { DriveStorageLine } from './DriveStorageLine'
import { DropView } from './dnd/DropView'
import { SidebarDropLayer } from './dnd/drop-layer'
import { FolderTree } from './FolderTree'
import { PeerAccess } from './list/PeerAccess'
import { usePickUpload } from './list/UploadButton'
import { NewDocumentEntries } from './NewDocumentEntries'

/** The folder of the address, or null. The menu "New" puts into it. */
function useShownFolder() {
    const { pathname } = useUrl()
    const start = `${sectionHref('files')}/folder/`
    return pathname.startsWith(start) ? pathname.slice(start.length) : null
}

export function DriveSidebar() {
    const folder = useShownFolder()
    const { canWriteFolder, isGuest } = useDriveRights(folder)
    const { hasOwnFiles } = useHasOwnFiles(isGuest)
    return (
        <SidebarNav>
            <NewMenu folder={folder} isVisible={canWriteFolder} />
            <OwnFiles isVisible={!isGuest || hasOwnFiles} />
            <SectionItem section="shared" icon={UserPlus} />
            <SectionItem section="recent" icon={Clock} />
            <SectionItem section="starred" icon={Star} />
            <SidebarDivider />
            <OwnTrash isVisible={!isGuest} />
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

// A guest makes no files of their own, and what a guest trashes goes to the trash of the owner of the folder
function OwnFiles({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <>
            <SidebarDropLayer>
                <DropView folder={{ folder: null, above: [] }} name={SECTION_TITLES.files}>
                    <SectionItem section="files" icon={HardDrive} />
                </DropView>
                <FolderTree parent={null} depth={0} />
            </SidebarDropLayer>
            <SidebarDivider />
        </>
    )
}

function OwnTrash({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <>
            <SectionItem section="trash" icon={Trash2} />
            <SidebarDivider />
        </>
    )
}

function NewMenu({ folder, isVisible }: { folder: string | null; isVisible: boolean }) {
    const upload = usePickUpload(folder)
    const openDialog = useItemDialogStore(s => s.open)
    const newDocument = useNewDocument(folder)
    if (!isVisible) return null
    return (
        <>
            {/* The history of a file has no list, which also loads the other packages */}
            <PeerAccess />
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
                <NewDocumentEntries parent={folder} onNew={newDocument} />
                <Menu.Item label="Upload" icon={Upload} onSelect={upload} />
            </Menu>
        </>
    )
}

/** Makes a document and opens it. The sidebar of a phone can close before the answer, so the mutation opens it. */
function useNewDocument(folder: string | null) {
    const openMade = useOpenMade()
    const create = useNewDocumentCall()
    const make = useMutation({
        mutationFn: async (kind: PeerKind) => {
            const made = await create({
                type: kind.type,
                name: kind.defaultName,
                parent: folder,
            })
            openMade(made, folder)
        },
    })
    return (kind: PeerKind) => make.mutate(kind)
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
