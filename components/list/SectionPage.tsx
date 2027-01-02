import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { EmptyState } from '@tinycld/core/client/components/EmptyState'
import type { Href } from 'one'
import { View } from 'react-native'
import { useCalmPage } from '../../hooks/use-calm-page'
import { useDrivePage } from '../../hooks/use-drive-page'
import { SECTION_TITLES, type Section, sectionHref } from '../../lib/drive-hrefs'
import { DetailsPanel } from '../details/DetailsPanel'
import { DragLayer } from '../dnd/DragLayer'
import { PageDropLayer } from '../dnd/drop-layer'
import { FilePreview } from './FilePreview'
import { ItemsBody } from './ItemsBody'
import { ListHeader } from './ListHeader'
import { SelectionBar } from './SelectionBar'
import { TreeDropZone } from './TreeDropZone'
import { UploadRows } from './UploadRows'

/** One page of the list: a section, or a folder of My Files. */
export function SectionPage({ section, folder }: { section: Section; folder: string | null }) {
    const page = useCalmPage(useDrivePage(section, folder))
    if (page.isGone) return <GoneFolder home={page.home} />
    const shownIds = page.items.map(item => item.id)
    return (
        <PageDropLayer>
            <View className="min-h-0 flex-1 flex-row bg-background">
                <View className="min-w-0 flex-1">
                    <DocumentTitle
                        pkg="Drive"
                        title={section === 'files' && !folder ? undefined : page.title}
                    />
                    <ListHeader page={page} />
                    <TreeDropZone folder={folder} isEnabled={page.canUpload}>
                        <UploadRows
                            folder={folder}
                            shownIds={shownIds}
                            // A file goes into a folder or into My Files
                            isVisible={section === 'files'}
                        />
                        <ItemsBody page={page} />
                        <SelectionBar page={page} />
                    </TreeDropZone>
                </View>
                <DetailsPanel page={page} />
                <FilePreview items={page.items} />
                <DragLayer />
            </View>
        </PageDropLayer>
    )
}

// One answer for a folder that does not exist and for one that the user cannot read
function GoneFolder({ home }: { home: 'files' | 'shared' }) {
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle pkg="Drive" />
            <EmptyState
                message="This folder does not exist, or you cannot open it."
                action={{
                    label: `Go to ${SECTION_TITLES[home]}`,
                    href: sectionHref(home) as Href,
                }}
            />
        </View>
    )
}
