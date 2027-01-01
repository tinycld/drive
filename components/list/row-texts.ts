import { formatBytes, formatDate } from '@tinycld/core/shared/lib/format-utils'
import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'

/** What a row and a card say of an item. */
export function textsOf(item: DriveItem, page: DrivePage) {
    const owner = item.ownerId === page.userId ? 'me' : (item.owner?.name ?? '')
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
