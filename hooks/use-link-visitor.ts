// Who the visitor of a link is, also through a sign-in by code on the page

import { currentSession } from '@tinycld/core/client/lib/session'
import { type ShareVisitor, useShareVisitor } from '@tinycld/core/client/lib/share-visitor'
import { useCallback, useRef, useState } from 'react'
import { askVisitor } from '../lib/ask-visitor'

export function useLinkVisitor(token: string) {
    // A new answer after each sign-in: a guest who signs in again is the same user, with another right
    const [signIns, setSignIns] = useState(0)
    const visitor = useShareVisitor(() => askVisitor(token), `${token} ${signIns}`)
    // The page stays while a new answer comes: it has what the visitor typed, and the focus
    const known = useRef<ShareVisitor | null>(null)
    if (visitor.kind !== 'loading') known.current = visitor
    const noteSignIn = useCallback(() => setSignIns(count => count + 1), [])
    return { visitor: known.current ?? visitor, hasSignedIn: signIns > 0, noteSignIn }
}

export type LinkVisitor = ReturnType<typeof useLinkVisitor>

/** The account of a signed-in visitor, as the sign-in of the app has it. */
export function accountOf({ visitor }: LinkVisitor) {
    return visitor.kind === 'anonymous' ? null : (currentSession()?.auth.user ?? null)
}
