import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useFieldArray, useForm, zodResolver } from '@tinycld/core/client/ui/form'
import type { Rpc } from '../ferrobase-rpc'
import { type InviteValues, inviteSchema, invitesOf } from '../lib/invite-form'

const EMPTY: InviteValues = { query: '', role: 'editor', pending: [], message: '' }

/** The people that the owner adds. "Done" sends them, and then closes the dialog. */
export function useInviteForm(itemId: string, close: () => void) {
    const connection = useFerrobase().connection as Connection<Rpc>
    const form = useForm<InviteValues>({
        resolver: zodResolver(inviteSchema),
        defaultValues: EMPTY,
        mode: 'onSubmit',
    })
    const pending = useFieldArray({ control: form.control, name: 'pending' })

    const send = useMutation({
        mutationFn: async (values: InviteValues) => {
            for (const { role, emails } of invitesOf(values)) {
                await connection.call('drive.invite', {
                    item: itemId,
                    emails,
                    role,
                    message: values.message,
                })
            }
        },
        onSuccess: close,
        onError: handleMutationErrorsWithForm({
            setError: form.setError,
            getValues: form.getValues,
        }),
    })

    return {
        form,
        pending: pending.fields,
        isSaving: send.isPending,
        add: (email: string, name: string) => {
            if (!pending.fields.some(person => person.email === email)) {
                pending.append({ email, name, role: form.getValues('role') })
            }
            form.setValue('query', '')
            form.clearErrors()
        },
        setRole: (index: number, role: InviteValues['role']) =>
            form.setValue(`pending.${index}.role`, role),
        drop: pending.remove,
        submit: () =>
            void form.handleSubmit(values => {
                if (send.isPending) return
                if (invitesOf(values).length === 0) close()
                else send.mutate(values)
            })(),
    }
}

export type InviteForm = ReturnType<typeof useInviteForm>
