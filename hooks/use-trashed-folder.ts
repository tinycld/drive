import { usePackage } from '@ferrobase/client/react'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import schema from '../schema'

/** The folder is in the trash, or the user cannot read it: an item cannot go back into it. Null is My Files. */
export function useTrashedFolder(folder: string | null) {
    const items = usePackage('drive').collection(schema.items)
    const { record, isLoading } = useRecord(items, folder)
    if (folder === null || isLoading) return false
    return !record || record.trashed_at != null || record.trashed_root != null
}
