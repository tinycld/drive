import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ChevronDown, ChevronRight, Folder, type LucideIcon } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useChildFolders } from '../../hooks/use-folder-tree'
import { useItemsAccess } from '../../hooks/use-items-access'
import { useSharedItems } from '../../hooks/use-shared-items'

/** The choice of a folder: null is My Files, undefined is no choice. */
export interface FolderChoice {
    selected: string | null | undefined
    select: (folder: string | null) => void
}

interface TreeProps {
    /** The items that move: a folder does not go into itself */
    excluded: ReadonlySet<string>
    chooser: FolderChoice
}

/** The folders of one level. Each level is read when its folder opens. */
export function PickerTree({
    parent,
    depth,
    ...tree
}: TreeProps & { parent: string | null; depth: number }) {
    const { folders } = useChildFolders(parent)
    const nodes = folders
        .filter(folder => !tree.excluded.has(folder.id))
        .map(folder => (
            <PickerNode key={folder.id} id={folder.id} name={folder.name} depth={depth} {...tree} />
        ))
    return <View>{nodes}</View>
}

/** The folders of other people that are shared with the user with the right to write. */
export function SharedRoots(tree: TreeProps) {
    const { rows } = useSharedItems(true)
    const folders = rows.filter(row => row.isFolder && !tree.excluded.has(row.id))
    // One set of queries for all roots: a query of each folder uses up the queries of the connection
    const { writable, isCut, isError, retry } = useItemsAccess(folders.map(folder => folder.id))
    const nodes = folders
        .filter(folder => writable.has(folder.id))
        .map(({ id, name }) => <PickerNode key={id} id={id} name={name} depth={0} {...tree} />)
    return (
        <View>
            {nodes}
            <CutNotice isVisible={isCut} />
            <RightsFailed isVisible={isError} onRetry={retry} />
        </View>
    )
}

function RightsFailed({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View className="items-start gap-1 px-3 py-2">
            <Text role="alert" className="text-xs text-danger">
                The folders that are shared with you did not load.
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Try again</ButtonText>
            </Button>
        </View>
    )
}

function CutNotice({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="px-3 py-2 text-xs text-muted-foreground">
            Too many folders are shared with you. This list shows only some of them.
        </Text>
    )
}

function PickerNode({
    id,
    name,
    depth,
    ...tree
}: TreeProps & { id: string; name: string; depth: number }) {
    const [isOpen, setOpen] = useState(false)
    const color = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    const Chevron = isOpen ? ChevronDown : ChevronRight
    return (
        <View>
            <View className="flex-row items-center" style={{ paddingLeft: depth * 20 }}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${isOpen ? 'Close' : 'Expand'} ${name}`}
                    aria-expanded={isOpen}
                    className={`items-center justify-center p-1 ${touchTarget}`}
                    onPress={() => setOpen(!isOpen)}
                >
                    <Chevron size={14} color={color} />
                </Pressable>
                <View className="min-w-0 flex-1">
                    <PickerRow
                        isVisible
                        name={name}
                        icon={Folder}
                        isSelected={tree.chooser.selected === id}
                        onPress={() => tree.chooser.select(id)}
                    />
                </View>
            </View>
            <Below id={id} depth={depth} isVisible={isOpen} {...tree} />
        </View>
    )
}

function Below({
    id,
    depth,
    isVisible,
    ...tree
}: TreeProps & { id: string; depth: number; isVisible: boolean }) {
    if (!isVisible) return null
    return <PickerTree parent={id} depth={depth + 1} {...tree} />
}

interface RowProps {
    isVisible: boolean
    name: string
    icon: LucideIcon
    isSelected: boolean
    onPress: () => void
}

export function PickerRow({ isVisible, name, icon: Icon, isSelected, onPress }: RowProps) {
    const color = useThemeColor(isSelected ? 'primary' : 'muted-foreground')
    const touchTarget = useTouchTarget()
    if (!isVisible) return null
    return (
        <Pressable
            accessibilityRole="button"
            aria-pressed={isSelected}
            accessibilityLabel={name}
            className={`flex-row items-center gap-2 rounded-lg px-3 py-2 ${touchTarget} ${isSelected ? 'bg-primary/10' : ''}`}
            onPress={onPress}
        >
            <Icon size={16} color={color} />
            <Text numberOfLines={1} className="flex-1 text-[13px] text-foreground">
                {name}
            </Text>
        </Pressable>
    )
}
