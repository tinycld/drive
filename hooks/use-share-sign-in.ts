// The two steps of the sign-in by code: the address, then the code from the mail. The id and the code come only from the
// forms, never from the address of the page

import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { useShareSession } from '@tinycld/core/client/lib/share-session'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { useState } from 'react'
import { z } from 'zod'
import { readShared, SHARE_API, type ShareRequest } from '../lib/share-api'
import {
    type CodeValues,
    codeSchema,
    type EmailValues,
    emailSchema,
    signedOutText,
} from '../lib/share-sign-in'
import { forUser, refusalTexts, timedRefusal } from '../lib/share-texts'
import { signOutHere } from './use-sign-out'

/** The routes of the link that the sign-in calls. */
export interface ShareAccess {
    request: ShareRequest
    signInByLink: ReturnType<typeof useShareSession>['signInByLink']
}

interface SentCode {
    id: string
    email: string
}

const codeAnswer = z.object({ id: z.string() })

export function useShareSignIn({ request }: ShareAccess) {
    const [sent, setSent] = useState<SentCode | null>(null)
    return {
        sent,
        email: useEmailForm(request, setSent),
        setSent,
        startAgain: () => setSent(null),
    }
}

export type ShareSignIn = ReturnType<typeof useShareSignIn>

const hasCode = (error: unknown, code: string) =>
    error instanceof Error && 'code' in error && error.code === code

/** `answer`, with each refusal as an error that the form can show. */
async function refused<T>(answer: Promise<T>): Promise<T> {
    try {
        return await forUser(timedRefusal(answer))
    } catch (error) {
        // The link closed or went away while the form was open
        if (error instanceof PublicShareError) throw new UserError(refusalTexts(error).text)
        // The one refusal of the server that belongs to a field of the form
        if (!(error instanceof Error && hasCode(error, 'invalid_name'))) throw error
        throw Object.assign(new UserError(error.message), { errors: { name: error.message } })
    }
}

function useEmailForm(request: ShareRequest, onSent: (sent: SentCode) => void) {
    const { control, setError, getValues, handleSubmit, formState } = useForm<EmailValues>({
        resolver: zodResolver(emailSchema),
        defaultValues: { email: '' },
    })
    const send = useMutation({
        mutationFn: async ({ email }: EmailValues) => {
            const { id } = await refused(readShared(request, 'code', codeAnswer, { email }))
            return { id, email }
        },
        onSuccess: onSent,
        onError: handleMutationErrorsWithForm({ setError, getValues, rootMessage: true }),
    })
    const submit = handleSubmit(values => {
        if (!send.isPending) send.mutate(values)
    })
    return {
        control,
        errors: formState.errors,
        isBusy: send.isPending,
        submit: () => void submit(),
    }
}

interface CodeFormOptions extends ShareAccess {
    sent: SentCode
    onNewCode: (sent: SentCode) => void
    onDone: () => void
}

/** The form of one address. Another address needs a new mount, so nothing of this one stays. */
export function useCodeForm({ request, signInByLink, sent, onNewCode, onDone }: CodeFormOptions) {
    const form = useForm<CodeValues>({
        resolver: zodResolver(codeSchema),
        defaultValues: { code: '', name: '' },
    })
    const { control, setError, getValues, handleSubmit, clearErrors, resetField, formState } = form
    const signIn = useMutation({
        mutationFn: ({ code, name }: CodeValues) => {
            const body = { id: sent.id, code, ...(name && { name }) }
            return refused(signInByLink(`${SHARE_API}/verify`, body))
        },
        onSuccess: onDone,
        onError: handleMutationErrorsWithForm({ setError, getValues, rootMessage: true }),
    })
    // For a device where a person is signed in: the code is not used yet
    const signOut = useMutation({
        mutationFn: signOutHere,
        onSuccess: () => clearErrors('root'),
        onError: handleMutationErrorsWithForm({ setError, getValues, rootMessage: true }),
    })
    const newCode = useMutation({
        mutationFn: async () => {
            const { id } = await refused(
                readShared(request, 'code', codeAnswer, { email: sent.email })
            )
            return { id, email: sent.email }
        },
        onMutate: () => clearErrors(),
        onSuccess: next => {
            resetField('code')
            signIn.reset()
            signOut.reset()
            onNewCode(next)
        },
        onError: handleMutationErrorsWithForm({ setError, getValues, rootMessage: true }),
    })
    const submit = handleSubmit(values => {
        if (signIn.isPending) return
        signOut.reset()
        signIn.mutate(values)
    })
    return {
        control,
        errors: formState.errors,
        isBusy: signIn.isPending || signOut.isPending,
        // The server gives this answer only to the person who reads the mailbox
        needsAccount: hasCode(signIn.error, 'full_sign_in'),
        needsSignOut: hasCode(signIn.error, 'already_signed_in') && !signOut.isSuccess,
        signedOut: signOut.isSuccess ? signedOutText(signOut.data) : null,
        signOut: () => signOut.mutate(),
        isAskingCode: newCode.isPending,
        sendAgain: () => {
            if (!newCode.isPending) newCode.mutate()
        },
        submit: () => void submit(),
    }
}
