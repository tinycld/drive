import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { Button } from '@tinycld/core/client/ui/button'
import { PlainInput } from '@tinycld/core/client/ui/PlainInput'
import { ArrowLeft, PanelLeft } from 'lucide-react-native'
import { View } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { folderHref, sectionHref } from '../../lib/drive-hrefs'
import { Breadcrumb } from './Breadcrumb'
import { HeaderMenu } from './HeaderMenu'
import { NewFolderButton } from './NewFolderButton'
import { RenameFolderButton } from './RenameFolderButton'
import { UploadButton, UploadIconButton } from './UploadButton'
import { SortMenu, ViewToggle } from './ViewControls'

export function ListHeader({ page }: { page: DrivePage }) {
    const isPhone = useBreakpoint() === 'mobile'
    return (
        <View
            // The buttons that write show only after this, so a spec can say that one is not there
            testID={page.isRightKnown ? 'drive-rights-known' : undefined}
            className="border-b border-border"
        >
            <View testID="drive-header" className="gap-1 px-3 py-3 md:px-4">
                <PhoneRows page={page} isVisible={isPhone} />
                <WideRows page={page} isVisible={!isPhone} />
            </View>
        </View>
    )
}

/** Two rows: the name with the way up, then the search. The other controls are behind one menu. */
function PhoneRows({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    if (!isVisible) return null
    const isInFolder = page.folder !== null
    return (
        <>
            <View className="flex-row items-center gap-1">
                <OpenSidebarButton isVisible />
                <UpButton page={page} isVisible={isInFolder} />
                <PageHeading
                    numberOfLines={1}
                    className="min-w-0 flex-1 text-xl font-bold text-foreground"
                >
                    {page.title}
                </PageHeading>
                <UploadIconButton folder={page.folder} isVisible={page.canUpload} />
                <HeaderMenu page={page} />
            </View>
            <SearchInput page={page} />
        </>
    )
}

function WideRows({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <>
            <Breadcrumb page={page} isVisible={page.folder !== null} />
            <View className="flex-row flex-wrap items-center justify-between gap-2">
                <View className="min-w-0 flex-row items-center gap-2">
                    <PageHeading className="shrink text-xl font-bold text-foreground">
                        {page.title}
                    </PageHeading>
                    <RenameFolderButton folder={page.folder} />
                    <HelpIcon topic="drive:getting-started" size={18} />
                </View>
                {/* A view of React Native does not shrink by itself: without `shrink` the buttons are out of the
                    screen */}
                <View className="min-w-0 shrink grow flex-row flex-wrap items-center justify-end gap-2">
                    <SearchInput page={page} />
                    {/* A list that did not load has no head of a table, and another order can load it */}
                    <SortMenu page={page} isVisible={page.view.mode === 'grid' || page.isError} />
                    <ViewToggle page={page} />
                    <NewFolderButton folder={page.folder} isVisible={page.canUpload} />
                    <UploadButton folder={page.folder} isVisible={page.canUpload} />
                </View>
            </View>
        </>
    )
}

function SearchInput({ page }: { page: DrivePage }) {
    const placeholderColor = useThemeColor('field-placeholder')
    return (
        <PlainInput
            testID="drive-search-input"
            accessibilityLabel="Search in Files"
            placeholder="Search in Files"
            placeholderTextColor={placeholderColor}
            value={page.typed}
            onChangeText={page.setTyped}
            // A file name is not a sentence
            autoCorrect={false}
            autoCapitalize="none"
            className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground md:w-[250px]"
        />
    )
}

/** On a phone, the sidebar is a drawer that this button opens. */
function OpenSidebarButton({ isVisible }: { isVisible: boolean }) {
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)
    const color = useThemeColor('foreground')
    if (!isVisible) return null
    return (
        <Button
            variant="ghost"
            size="icon"
            accessibilityLabel="Open sidebar"
            onPress={() => setDrawerOpen(true)}
        >
            <PanelLeft size={18} color={color} />
        </Button>
    )
}

function UpButton({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    const color = useThemeColor('foreground')
    const above = page.crumbs.at(-2)
    const goUp = useNavigateBack(() => (above ? folderHref(above.id) : sectionHref(page.home)))
    if (!isVisible) return null
    return (
        <Button variant="ghost" size="icon" accessibilityLabel="Go up" onPress={goUp}>
            <ArrowLeft size={20} color={color} />
        </Button>
    )
}
