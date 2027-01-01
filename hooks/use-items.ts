import { type ItemsView, useFolderItems } from './use-folder-items'
import { useSharedItems, useStarredItems } from './use-shared-items'

export type { DriveItem } from './use-folder-items'

/** The items of a section or of a folder. The page puts them in its order. */
export function useItems(view: ItemsView) {
    const folder = useFolderItems(view)
    const shared = useSharedItems(view.section === 'shared')
    const starred = useStarredItems(view.section === 'starred')
    const sources = { files: folder, recent: folder, trash: folder, shared, starred }
    const { rows, isLoading, isError } = sources[view.section]
    const isCut = view.section !== 'shared' && view.section !== 'starred' && folder.isCut
    return {
        items: rows,
        isLoading,
        isError,
        isCut,
        isStraysCut: folder.isStraysCut,
        isStraysError: folder.isStraysError,
    }
}
