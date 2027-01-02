// What the page of a link offers below the file: the sign-in by code, or the line of a signed-in guest

import { useQueryClient } from '@tanstack/react-query'
import { useShareSession } from '@tinycld/core/client/lib/share-session'
import { useState } from 'react'
import { SHARE_API } from '../lib/share-api'
import { lineRole, offeredRole, offerText, signedInText } from '../lib/share-sign-in'
import { accountOf, type LinkVisitor } from './use-link-visitor'
import { useSignOut } from './use-sign-out'

interface SignInBarOptions {
    token: string
    link: LinkVisitor
    /** False when the page only shows the file of this type. */
    hasEditor: boolean
    hasNoCode: boolean
}

export function useSignInBar({ token, link, hasEditor, hasNoCode }: SignInBarOptions) {
    const { session, request, signInByLink } = useShareSession({
        address: `${SHARE_API}/open`,
        token,
    })
    const [isOpen, setOpen] = useState(false)
    const queryClient = useQueryClient()
    const signOut = useSignOut()
    const account = accountOf(link)
    const ownRole = 'role' in link.visitor ? link.visitor.role : null
    const linkRole = session?.role ?? 'viewer'
    // While the answer about the visitor comes, nobody knows what a sign-in gives
    const offered =
        hasNoCode || link.isAsking ? null : offeredRole(linkRole, account, ownRole ?? null)
    const role = lineRole(linkRole, account, ownRole, link.signedInAs)
    const line = role && account?.email ? signedInText(account.email, role, hasEditor) : null
    const isSignedInHere = account !== null && account.id === link.signedInAs
    // A code can give a guest with a weaker share more, but not after the sign-in on this page. With no editor, the
    // page says nothing about it beside the line
    const isOffered = line === null || (hasEditor && !isSignedInHere)
    const inDrive = link.visitor.kind === 'guest' && !hasEditor ? link.visitor.href : null

    return {
        offer: isOffered && offered ? offerText(offered, hasEditor) : null,
        line,
        inDrive,
        hasSignedIn: isSignedInHere,
        signOut,
        isOpen,
        access: { request, signInByLink },
        open: () => {
            signOut.reset()
            setOpen(true)
        },
        // The link can have another role, or be gone, since the page read it
        close: () => {
            setOpen(false)
            void queryClient.invalidateQueries({ queryKey: ['drive.share', token] })
        },
        signedIn: () => {
            setOpen(false)
            link.noteSignIn()
        },
    }
}
