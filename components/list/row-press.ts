import { consumeContextMenuPressSuppression } from '@tinycld/core/client/components/context-menu-press-guard'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import { useDetailsStore } from '../../stores/details-store'

/** A press of a row or a card opens its folder. Where the details fit beside the list, it shows those of the rest. */
export function pressOf(item: DriveItem, page: DrivePage) {
    const opens = item.isFolder && !page.isTrash
    if (!opens && !page.hasSidePanel) return undefined
    return () => {
        // The finger that lifts after a long press is no tap
        if (consumeContextMenuPressSuppression(Date.now())) return
        if (opens) page.open(item.id)
        else useDetailsStore.getState().show(item.id)
    }
}
