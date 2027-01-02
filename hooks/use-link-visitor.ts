// Who the visitor of a link is, also through a sign-in by code on the page

import { currentSession } from '@tinycld/core/client/lib/session'
import { type ShareVisitor, useShareVisitor } from '@tinycld/core/client/lib/share-visitor'
import { useCallback, useRef, useState } from 'react'
import { askVisitor } from '../lib/ask-visitor'

export function useLinkVisitor(token: string) {
    // A new answer after each sign-in: a guest who signs in again is the same user, with another right
    const [signIns, setSignIns] = useState({ count: 0, user: null as string | null })
    const visitor = useShareVisitor(() => askVisitor(token), `${token} ${signIns.count}`)
    // The page stays while a new answer comes: it has what the visitor typed, and the focus
    const known = useRef<Known | null>(null)
    const user = currentSession()?.auth.user?.id ?? null
    if (visitor.kind !== 'loading') known.current = { visitor, user }
    // The answer about another user, such as of a sign-in in another tab, says nothing about this one
    const last = known.current
    const isOfAnother = last !== null && last.visitor.kind !== 'anonymous' && last.user !== user
    const noteSignIn = useCallback(() => {
        const signedIn = currentSession()?.auth.user?.id ?? null
        setSignIns(({ count }) => ({ count: count + 1, user: signedIn }))
    }, [])
    return {
        visitor: (isOfAnother ? null : last?.visitor) ?? visitor,
        isAsking: visitor.kind === 'loading',
        /** The user that a sign-in on this page signed in, which another tab can have taken the place of. */
        signedInAs: signIns.user,
        noteSignIn,
    }
}

interface Known {
    visitor: ShareVisitor
    user: string | null
}

export type LinkVisitor = ReturnType<typeof useLinkVisitor>

/** The account of a signed-in visitor, as the sign-in of the app has it. */
export function accountOf({ visitor }: LinkVisitor) {
    return visitor.kind === 'anonymous' ? null : (currentSession()?.auth.user ?? null)
}
