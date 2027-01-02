import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useFieldArray, useForm, zodResolver } from '@tinycld/core/client/ui/form'
import type { Rpc } from '../ferrobase-rpc'
import {
    hasAccessText,
    type InviteValues,
    inviteSchemaOf,
    invitesOf,
    withoutAddresses,
} from '../lib/invite-form'

const EMPTY: InviteValues = { query: '', role: 'editor', pending: [], message: '' }

/** The people that the owner adds. "Done" sends them, and then closes the dialog. */
export function useInviteForm(
    itemId: string,
    holders: ReadonlyMap<string, string>,
    close: () => void
) {
    const connection = useFerrobase().connection as Connection<Rpc>
    const form = useForm<InviteValues>({
        resolver: zodResolver(inviteSchemaOf(holders)),
        defaultValues: EMPTY,
        mode: 'onSubmit',
    })
    const pending = useFieldArray({ control: form.control, name: 'pending' })

    // After each call, so a new try after a failure sends only the others
    const forget = (emails: readonly string[]) => {
        const left = withoutAddresses(form.getValues(), emails)
        form.setValue('query', left.query)
        pending.replace(left.pending)
    }

    const send = useMutation({
        mutationFn: async (values: InviteValues) => {
            const skipped: string[] = []
            for (const { role, emails } of invitesOf(values)) {
                const answer = await connection.call('drive.invite', {
                    item: itemId,
                    emails,
                    role,
                    message: values.message,
                })
                skipped.push(...answer.skipped)
                forget(emails)
            }
            return skipped
        },
        // The server skips a person who got access on another screen a moment before
        onSuccess: skipped => {
            if (skipped.length === 0) return close()
            const names = skipped.map(email => hasAccessText(holders.get(email) ?? email))
            form.setError('root', { message: names.join(' ') })
        },
        onError: handleMutationErrorsWithForm({
            setError: form.setError,
            getValues: form.getValues,
        }),
    })

    return {
        holders,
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
