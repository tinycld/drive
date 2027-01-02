import type { DriveItem } from '../../hooks/use-items'
import type { RowList } from '../../hooks/use-row-list'
import type { ListColumns } from '../../lib/list-columns'
import { ItemCard } from './ItemCard'
import { ItemRow } from './ItemRow'

interface Props {
    item: DriveItem
    list: RowList
    isShared: boolean
    isStarred: boolean
    /** Null shows a card. */
    columns: ListColumns | null
}

export function ListRowOrCard({ columns, ...row }: Props) {
    if (columns === null) return <ItemCard {...row} />
    return <ItemRow {...row} columns={columns} />
}
