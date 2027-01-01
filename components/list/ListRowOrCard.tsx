import type { DrivePage } from '../../hooks/use-drive-page'
import type { DriveItem } from '../../hooks/use-items'
import type { ListColumns } from '../../lib/list-columns'
import { ItemCard } from './ItemCard'
import { ItemRow } from './ItemRow'

interface Props {
    item: DriveItem
    page: DrivePage
    /** Null shows a card. */
    columns: ListColumns | null
}

export function ListRowOrCard({ item, page, columns }: Props) {
    if (columns === null) return <ItemCard item={item} page={page} />
    return <ItemRow item={item} page={page} columns={columns} />
}
