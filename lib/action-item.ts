import type { DriveItem } from '../hooks/use-items'

/** What an action needs of an item. A row of a list has it. */
export type ActionItem = Pick<
    DriveItem,
    'id' | 'name' | 'isFolder' | 'parent' | 'ownerId' | 'file' | 'mimeType' | 'size'
>
