import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { ChevronDown, ChevronRight, Folder } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useChildFolders } from '../hooks/use-folder-tree'
import { folderHref, openFolder } from '../lib/drive-hrefs'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { DropView } from './dnd/DropView'

/** The folders of one level. Each level is read when its folder opens. */
export function FolderTree({
    parent,
    depth,
    above = [],
}: {
    parent: string | null
    depth: number
    /** The folders above this level, for a drag. */
    above?: readonly string[]
}) {
    const { folders, isCut } = useChildFolders(parent)
    const nodes = folders.map(folder => (
        <FolderNode key={folder.id} id={folder.id} name={folder.name} depth={depth} above={above} />
    ))
    return (
        <View>
            {nodes}
            <CutNotice isVisible={isCut} depth={depth} />
        </View>
    )
}

function CutNotice({ isVisible, depth }: { isVisible: boolean; depth: number }) {
    if (!isVisible) return null
    return (
        <Text
            className="py-1 pr-3 text-xs text-muted-foreground"
            style={{ marginLeft: depth * 16 }}
        >
            Only the first 1,000 folders show here.
        </Text>
    )
}

interface NodeProps {
    id: string
    name: string
    depth: number
    above: readonly string[]
}

function FolderNode({ id, name, depth, above }: NodeProps) {
    const isOpen = useDriveUIStore(s => s.openFolders[id] ?? false)
    const setFolderOpen = useDriveUIStore(s => s.setFolderOpen)
    const setSearchQuery = useDriveUIStore(s => s.setSearchQuery)
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)
    const isPhone = useBreakpoint() === 'mobile'
    const { pathname } = useUrl()
    const isActive = pathname === folderHref(id)
    const color = useThemeColor(isActive ? 'link' : 'muted-foreground')
    const touchTarget = useTouchTarget()
    const Chevron = isOpen ? ChevronDown : ChevronRight

    const open = () => {
        setSearchQuery('')
        setFolderOpen(id, true)
        openFolder(id)
        if (isPhone) setDrawerOpen(false)
    }

    return (
        <View>
            <DropView folder={{ folder: id, above }} name={name}>
                <View className="flex-row items-center" style={{ paddingLeft: depth * 16 }}>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${isOpen ? 'Close' : 'Expand'} ${name}`}
                        aria-expanded={isOpen}
                        className={`items-center justify-center p-1 ${touchTarget}`}
                        onPress={() => setFolderOpen(id, !isOpen)}
                    >
                        <Chevron size={14} color={color} />
                    </Pressable>
                    <Pressable
                        testID={`drive-folder-${name}`}
                        accessibilityRole="button"
                        aria-current={isActive ? 'page' : undefined}
                        className={`min-w-0 flex-1 flex-row items-center gap-1.5 rounded-lg py-1.5 pr-3 ${touchTarget}`}
                        onPress={open}
                    >
                        <Folder size={16} color={color} />
                        <Text numberOfLines={1} className="flex-1 text-xs text-foreground">
                            {name}
                        </Text>
                    </Pressable>
                </View>
            </DropView>
            <Children id={id} depth={depth} isVisible={isOpen} above={above} />
        </View>
    )
}

function Children({
    id,
    depth,
    above,
    isVisible,
}: Omit<NodeProps, 'name'> & { isVisible: boolean }) {
    if (!isVisible) return null
    return <FolderTree parent={id} depth={depth + 1} above={[...above, id]} />
}
