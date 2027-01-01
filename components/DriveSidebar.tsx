import {
    SidebarDivider,
    SidebarItem,
    SidebarNav,
} from '@tinycld/core/client/components/sidebar-primitives'
import { openHelp, openHelpPackage } from '@tinycld/core/client/lib/help/open-help'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import {
    Clock,
    HardDrive,
    HelpCircle,
    Laptop,
    type LucideIcon,
    Star,
    Trash2,
    UserPlus,
} from 'lucide-react-native'
import { openSection, SECTION_TITLES, type Section, sectionHref } from '../lib/drive-hrefs'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { FolderTree } from './FolderTree'

export function DriveSidebar() {
    return (
        <SidebarNav>
            <SectionItem section="files" icon={HardDrive} />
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
        </SidebarNav>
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
