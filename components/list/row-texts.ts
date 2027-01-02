import { formatBytes, formatDate } from '@tinycld/core/shared/lib/format-utils'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'

/** What a row and a card say of an item. */
export function textsOf(item: DriveItem, page: Pick<DrivePage, 'isGuest' | 'isTrash' | 'userId'>) {
    // A new item of a guest has the guest as owner only until the server gives it to the owner of the top folder
    const mine = page.isGuest ? '' : 'me'
    const owner = item.ownerId === page.userId ? mine : (item.owner?.name ?? '')
    const date = formatDate((page.isTrash ? item.trashedAt : item.updated) ?? null)
    const size = item.isFolder ? '—' : formatBytes(item.size)
    const detail = page.isTrash ? `Deleted ${date}` : date
    const label = page.isTrash ? `${item.name} ${date}` : `${item.name} ${owner} ${date}`
    return {
        owner,
        date,
        size,
        line: item.isFolder ? detail : `${detail} · ${size}`,
        label,
    }
}
