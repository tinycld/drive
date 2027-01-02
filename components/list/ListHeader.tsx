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
import { NewFolderButton } from './NewFolderButton'
import { RenameFolderButton } from './RenameFolderButton'
import { UploadButton } from './UploadButton'
import { SortMenu, ViewToggle } from './ViewControls'

export function ListHeader({ page }: { page: DrivePage }) {
    const isPhone = useBreakpoint() === 'mobile'
    const placeholderColor = useThemeColor('field-placeholder')
    const isInFolder = page.folder !== null
    return (
        <View
            // The buttons that write show only after this, so a spec can say that one is not there
            testID={page.isRightKnown ? 'drive-rights-known' : undefined}
            className="gap-1 border-b border-border px-3 py-3 md:px-4"
        >
            <Breadcrumb page={page} isVisible={isInFolder && !isPhone} />
            <View className="flex-row flex-wrap items-center justify-between gap-2">
                <View className="min-w-0 flex-row items-center gap-2">
                    <OpenSidebarButton isVisible={isPhone} />
                    <UpButton page={page} isVisible={isInFolder && isPhone} />
                    <PageHeading className="shrink text-xl font-bold text-foreground">
                        {page.title}
                    </PageHeading>
                    <RenameFolderButton folder={page.folder} />
                    <HelpIcon topic="drive:getting-started" size={18} />
                </View>
                {/* A view of React Native does not shrink by itself: without `shrink` the buttons of a phone are
                    out of the screen. There the search has a line of its own, as the buttons leave it no room */}
                <View className="min-w-0 shrink grow flex-row flex-wrap items-center justify-end gap-2">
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
                        className="min-w-0 grow basis-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground md:w-[250px] md:grow-0 md:basis-auto"
                    />
                    {/* A list that did not load has no head of a table, and another order can load it */}
                    <SortMenu
                        page={page}
                        isVisible={isPhone || page.view.mode === 'grid' || page.isError}
                    />
                    <ViewToggle page={page} />
                    <NewFolderButton folder={page.folder} isVisible={page.canUpload} />
                    <UploadButton folder={page.folder} isVisible={page.canUpload} />
                </View>
            </View>
        </View>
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
