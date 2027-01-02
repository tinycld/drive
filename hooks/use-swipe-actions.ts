import type { SwipeAction } from '@tinycld/core/client/components/SwipeableRow'
import { Download, FolderInput, Star, StarOff, Trash2 } from 'lucide-react-native'
import { useItemDialogStore } from '../stores/item-dialog-store'
import type { DrivePage } from './use-drive-page'
import { useItemActions } from './use-item-actions'
import type { DriveItem } from './use-items'
import { usePerson } from './use-person'

/** The actions that a swipe of a row of a phone shows. Each one is in the menu of the row too. */
export function useSwipeActions(item: DriveItem, page: DrivePage): SwipeAction[] {
    const actions = useItemActions()
    const open = useItemDialogStore(s => s.open)
    const owner = usePerson(item.ownerId)
    const isStarred = page.marks.stateByItem.get(item.id)?.is_starred ?? false
    const canChange = page.canWrite && !page.fixed.has(item.id)

    if (page.isTrash) {
        if (!canChange) return []
        const remove = () => open({ kind: 'delete', items: [item] })
        return [{ icon: Trash2, label: 'Delete', tone: 'danger', onPress: remove }]
    }
    const trash = () => actions.trash([item], { treeOwned: page.treeOwned, ownerName: owner?.name })
    const move = () => open({ kind: 'move', items: [item] })
    const all: (SwipeAction & { isVisible: boolean })[] = [
        { icon: Trash2, label: 'Delete', tone: 'danger', onPress: trash, isVisible: canChange },
        { icon: FolderInput, label: 'Move', tone: 'primary', onPress: move, isVisible: canChange },
        {
            icon: Download,
            label: 'Download',
            tone: 'info',
            onPress: () => actions.download(item),
            isVisible: item.isFolder || Boolean(item.file),
        },
        {
            icon: isStarred ? StarOff : Star,
            label: isStarred ? 'Unstar' : 'Star',
            tone: 'warning',
            onPress: () => page.toggleStar(item.id),
            isVisible: page.canWrite && !page.unstarrable.has(item.id),
        },
    ]
    return all.filter(action => action.isVisible)
}
