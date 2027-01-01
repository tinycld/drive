import { consumeContextMenuPressSuppression } from '@tinycld/core/client/components/context-menu-press-guard'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'

/** A press of a row or a card opens its folder. */
export function pressOf(item: DriveItem, page: DrivePage) {
    if (!item.isFolder || page.isTrash) return undefined
    return () => {
        // The finger that lifts after a long press is no tap
        if (!consumeContextMenuPressSuppression(Date.now())) page.open(item.id)
    }
}
