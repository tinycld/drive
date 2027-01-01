import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { saveNewRecord, useNewRecordId } from '@tinycld/core/client/lib/new-record'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { type ItemNameValues, itemNameSchema } from '../lib/item-name-schema'
import schema from '../schema'

export function useNewFolderForm(parent: string | null, close: () => void) {
    const { userId } = useFerrobase()
    const items = usePackage('drive').collection(schema.items)
    const { control, setError, getValues, handleSubmit, formState } = useForm<ItemNameValues>({
        resolver: zodResolver(itemNameSchema),
        defaultValues: { name: '' },
    })
    const record = useNewRecordId()
    const create = useMutation({
        mutationFn: ({ name }: ItemNameValues) =>
            saveNewRecord(items, record, {
                values: { name },
                insert: id =>
                    items.insert({
                        id,
                        name,
                        is_folder: true,
                        owner: userId ?? '',
                        parent,
                        size: 0,
                    }),
                change: (id, changed) =>
                    items.update(id, draft => {
                        Object.assign(draft, changed)
                    }),
            }),
        onSuccess: close,
        onError: handleMutationErrorsWithForm({
            setError,
            getValues,
            collection: 'drive/items',
            rootMessage: true,
        }),
    })
    const submit = handleSubmit(values => {
        // A second press after the first save ended would make a second folder
        if (!create.isPending) create.mutate(values)
    })
    return {
        control,
        errors: formState.errors,
        isBusy: create.isPending,
        submit: () => void submit(),
    }
}
