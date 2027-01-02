import { selectedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { formatDate } from '@tinycld/core/shared/lib/format-utils'
import { FolderOpen } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useBreadcrumb } from '../../hooks/use-breadcrumb'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { textsOf } from '../list/row-texts'
import { VersionsTab } from './VersionsTab'

interface Props {
    item: DriveItem
    page: DrivePage
}

/** The details of an item. A file that is not in the trash has a second tab, for its versions. */
export function DetailsContent({ item, page }: Props) {
    const [tab, setTab] = useState<Tab>('details')
    const hasVersions = !item.isFolder && !page.isTrash
    const isVersions = hasVersions && tab === 'versions'
    return (
        <>
            <Tabs isVisible={hasVersions} tab={tab} onChange={setTab} />
            <VersionsTab itemId={item.id} isVisible={isVersions} />
            <Details item={item} page={page} isVisible={!isVersions} />
        </>
    )
}

type Tab = 'details' | 'versions'

const TABS: { tab: Tab; label: string }[] = [
    { tab: 'details', label: 'Details' },
    { tab: 'versions', label: 'Versions' },
]

interface TabsProps {
    isVisible: boolean
    tab: Tab
    onChange: (tab: Tab) => void
}

function Tabs({ isVisible, tab, onChange }: TabsProps) {
    if (!isVisible) return null
    const tabs = TABS.map(choice => (
        <Pressable
            key={choice.tab}
            role="tab"
            {...selectedA11y(choice.tab === tab)}
            onPress={() => onChange(choice.tab)}
            className={`flex-1 items-center border-b-2 py-2 ${choice.tab === tab ? 'border-primary' : 'border-transparent'}`}
        >
            <Text
                className={`text-[13px] font-medium ${choice.tab === tab ? 'text-primary' : 'text-muted-foreground'}`}
            >
                {choice.label}
            </Text>
        </Pressable>
    ))
    return (
        <View role="tablist" className="flex-row border-b border-border">
            {tabs}
        </View>
    )
}

function Details({ item, page, isVisible }: Props & { isVisible: boolean }) {
    if (!isVisible) return null
    const texts = textsOf(item, page)
    // `textsOf` gives the date of the trash in the trash
    const modified = formatDate(item.updated ?? null)
    return (
        <View className="gap-4 p-4">
            <TrashedFrom item={item} isVisible={page.isTrash} />
            <Access item={item} page={page} />
            <View className="h-px bg-border" />
            <View className="gap-2">
                <Heading>File details</Heading>
                <DetailRow label="Type" value={item.isFolder ? 'Folder' : (item.mimeType ?? '')} />
                <DetailRow label="Size" value={texts.size} />
                <DetailRow label="Owner" value={texts.owner} />
                <DetailRow label="Modified" value={modified} />
            </View>
        </View>
    )
}

function TrashedFrom({ item, isVisible }: { item: DriveItem; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <>
            <View className="gap-2">
                <Heading>Original location</Heading>
                <Location folder={item.parent || null} />
                <DetailRow label="Deleted" value={formatDate(item.trashedAt ?? null)} />
            </View>
            <View className="h-px bg-border" />
        </>
    )
}

function Location({ folder }: { folder: string | null }) {
    const color = useThemeColor('muted-foreground')
    const { crumbs } = useBreadcrumb(folder)
    const path = ['My Files', ...crumbs.map(crumb => crumb.name)].join(' / ')
    return (
        <View className="flex-row items-center gap-2">
            <FolderOpen size={16} color={color} />
            <Text className="flex-1 text-xs text-muted-foreground">{path}</Text>
        </View>
    )
}

function Access({ item, page }: Props) {
    const isOwn = !page.isGuest && item.ownerId === page.userId
    const initial = isOwn ? 'Y' : (item.owner?.name ?? '').charAt(0)
    const ofOwn = page.marks.shared.has(item.id) ? 'Shared with others' : 'Private to you'
    const text = isOwn ? ofOwn : `Shared by ${item.owner?.name ?? 'another person'}`
    return (
        <View className="gap-2">
            <Heading>Who has access</Heading>
            <View className="flex-row items-center gap-2">
                <View className="size-7 items-center justify-center rounded-full bg-accent">
                    <Text className="text-[11px] font-semibold text-accent-foreground">
                        {initial}
                    </Text>
                </View>
                <Text className="text-xs text-muted-foreground">{text}</Text>
            </View>
        </View>
    )
}

const Heading = ({ children }: { children: string }) => (
    <Text accessibilityRole="header" className="mb-1 text-[13px] font-semibold text-foreground">
        {children}
    </Text>
)

function DetailRow({ label, value }: { label: string; value: string }) {
    return (
        <View className="flex-row py-1">
            <Text className="w-20 text-xs text-muted-foreground">{label}</Text>
            <Text numberOfLines={1} className="flex-1 text-xs text-foreground">
                {value}
            </Text>
        </View>
    )
}
