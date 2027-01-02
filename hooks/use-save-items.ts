import { useFerrobase, usePackage } from '@ferrobase/client/react'
import schema from '../schema'

interface Change {
    parent?: string | null
    trashed_at?: number | null
}

/**
 * The normal write of a move, a trash or a restore. It is at once on the screen while the store has the rows. A run
 * that waited for an earlier one can find that they left the store, and an update of such a row throws: then the write
 * is by id.
 */
export function useSaveItems() {
    const collection = usePackage('drive').collection(schema.items)
    const { connection } = useFerrobase()

    return (ids: string[], set: Change) => {
        if (ids.every(id => collection.get(id) !== undefined)) {
            return collection
                .update(ids, drafts => {
                    for (const draft of drafts) Object.assign(draft, set)
                })
                .when('settled')
        }
        return connection.write(
            ids.map(id => ({ op: 'update', collection: 'drive/items', id, set: { ...set } }))
        )
    }
}
