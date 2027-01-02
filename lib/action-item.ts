import type { DriveItem } from '../hooks/use-items'

/** What an action needs of an item. A row of a list has it. */
export type ActionItem = Pick<
    DriveItem,
    'id' | 'name' | 'isFolder' | 'parent' | 'ownerId' | 'file' | 'mimeType' | 'size'
>

interface ItemRow {
    id: string
    name: string
    is_folder: boolean
    parent?: string | null
    owner: string
    file?: string | null
    mime_type?: string | null
    size: number
}

/** The same from a row of the collection, for a part that has only the id of its item. */
export const actionItemOf = (row: ItemRow): ActionItem => ({
    id: row.id,
    name: row.name,
    isFolder: row.is_folder,
    parent: row.parent || null,
    ownerId: row.owner,
    file: row.file ?? null,
    mimeType: row.mime_type ?? '',
    size: row.size,
})
