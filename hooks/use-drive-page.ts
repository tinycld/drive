import { useFerrobase } from '@ferrobase/client/react'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useIsFocused } from 'one'
import { openFolder, SECTION_TITLES, type Section } from '../lib/drive-hrefs'
import { type Sort, sortRows } from '../lib/list-sort'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { useBreadcrumb } from './use-breadcrumb'
import { useDriveRights } from './use-drive-rights'
import { useItemMutations } from './use-item-mutations'
import { useItems } from './use-items'
import { useItemsAccess } from './use-items-access'
import { useListView } from './use-list-view'
import { useRowMarks } from './use-row-marks'
import { isSearch, useSearchItems } from './use-search-items'

const BY_NAME: Sort = { field: 'name', direction: 'asc' }

/** All that one page of the list shows and does. `folder` is null outside a folder. */
export function useDrivePage(section: Section, folder: string | null) {
    const isTrash = section === 'trash'
    const view = useListView(isTrash)
    const typed = useDriveUIStore(s => s.searchQuery)
    const setSearchQuery = useDriveUIStore(s => s.setSearchQuery)
    const listed = useItems({ section, folder, sort: view.sort })
    // A page stays mounted behind another one. Only the page in front searches: a connection has few live searches
    const isInFront = useIsFocused()
    const found = useSearchItems(isInFront ? typed : '')
    const isSearching = isSearch(typed)
    const path = useBreadcrumb(folder)
    const rights = useDriveRights(folder)
    const { userId } = useFerrobase()
    const hasSidePanel = useBreakpoint() === 'desktop'

    // The order by owner is in the app only, so a list that is cut cannot have it
    const canSortByOwner = !(isSearching ? found.isCut : listed.isCut)
    const sort = view.sort.field === 'owner' && !canSortByOwner ? BY_NAME : view.sort
    const items = sortRows(isSearching ? found.rows : listed.items, sort)
    const marks = useRowMarks(items.map(item => item.id))
    const mutations = useItemMutations(marks)
    // For a guest only a share gives a right, also on an item that has them as owner for a moment
    const others = items
        .filter(item => rights.isGuest || item.ownerId !== userId)
        .map(item => item.id)
    const access = useItemsAccess(others)

    return {
        /** The items of other people that the user cannot change. */
        fixed: new Set(others.filter(id => !access.writable.has(id))),
        treeOwned: access.treeOwned,
        /** The items that a guest cannot star: no share reaches them */
        unstarrable: new Set(rights.isGuest ? others.filter(id => !access.shared.has(id)) : []),
        section,
        folder,
        isTrash,
        title: folder ? (path.name ?? 'Loading…') : SECTION_TITLES[section],
        crumbs: path.crumbs,
        isGone: path.isGone,
        view: { ...view, sort },
        canSortByOwner,
        typed,
        setTyped: setSearchQuery,
        items,
        marks,
        userId,
        /** The details of an item fit beside the list. */
        hasSidePanel,
        isSearching,
        isLoading: isSearching ? found.isLoading : listed.isLoading,
        isError: isSearching ? found.isError : listed.isError,
        notice: noticeOf(isSearching, isSearching ? found : listed),
        emptyText: emptyTextOf(section, isSearching ? typed : null, rights.isGuest),
        canWrite: rights.canChange,
        isGuest: rights.isGuest,
        /** The section above a folder. A guest has My Files above an own tree from a time as a member */
        home: rights.isGuest && path.crumbs[0]?.ownerId === userId ? 'files' : rights.home,
        isRightKnown: rights.isKnown,
        /** A file goes into a folder or into My Files, so the other lists have no upload. */
        canUpload: rights.canWriteFolder && section === 'files' && !path.isGone,
        toggleStar: mutations.toggleStar,
        setStar: mutations.setStar,
        open: (id: string) => {
            setSearchQuery('')
            openFolder(id)
        },
    }
}

export type DrivePage = ReturnType<typeof useDrivePage>

interface Cuts {
    isCut: boolean
    isGroupsCut?: boolean
    isStraysCut?: boolean
    isStraysError?: boolean
}

function noticeOf(isSearching: boolean, cuts: Cuts) {
    const { isCut, isGroupsCut, isStraysCut, isStraysError } = cuts
    if (isSearching) {
        return isCut ? 'Showing the first 200 results. Type more to narrow the search.' : null
    }
    if (isCut) return 'Showing the first 9,500 items. Search to find others.'
    if (isGroupsCut) return 'Not all files that are shared with your groups show here.'
    if (isStraysError) return 'Your files from folders that you cannot open did not load.'
    return isStraysCut ? 'Not all your files from folders that you cannot open show here.' : null
}

function emptyTextOf(section: Section, searched: string | null, isGuest: boolean) {
    if (searched !== null) return `No results for "${searched}"`
    if (isGuest && section === 'shared') return 'Nothing is shared with you yet'
    return section === 'trash' ? 'Trash is empty' : 'No files in this location'
}
