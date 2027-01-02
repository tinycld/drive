import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useLiveForm } from '@tinycld/core/client/ui/forms'
import type { ActionItem } from '../lib/action-item'
import { type ItemNameValues, itemNameSchema } from '../lib/item-name-schema'
import schema from '../schema'

export function useRenameForm(item: ActionItem, close: () => void) {
    const items = usePackage('drive').collection(schema.items)
    const { record } = useRecord(items, item.id)
    const live = useLiveForm({
        schema: itemNameSchema,
        name: item.id,
        values: record && { name: record.name },
        collection: 'drive/items',
        rootMessage: true,
    })
    const rename = useMutation({
        mutationFn: (changes: Partial<ItemNameValues>) =>
            items.update(item.id, draft => {
                Object.assign(draft, changes)
            }),
        onSuccess: (_saved, changes) => {
            if (live.markSaved(changes).isClean) close()
        },
        onError: live.onError,
    })
    const isSaving = rename.isPending || live.isReading
    const save = async () => {
        if (isSaving) return
        const changes = await live.changes()
        if (!changes) return
        if (Object.keys(changes).length === 0) close()
        else rename.mutate(changes)
    }
    return {
        control: live.form.control,
        errors: live.form.formState.errors,
        isSaving,
        save: () => void save(),
    }
}
