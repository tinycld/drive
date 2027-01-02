// The sign-out on the page of a link, which has no other way to end the session of the device

import { useMutation } from '@tinycld/core/client/lib/mutations'
import { currentSession, signOutOf } from '@tinycld/core/client/lib/session'
import { signedOutText } from '../lib/share-sign-in'

/**
 * Signs the device out. False when the server did not confirm it, which core logs. It is no error: the device is signed
 * out. A sign-in that comes before the answer of the server would stop the sign-out there, so this waits for it.
 */
export async function signOutHere() {
    const session = currentSession()
    if (session === null) return true
    const { isEnded } = await signOutOf(session.auth)
    return isEnded
}

export function useSignOut() {
    const signOut = useMutation({ mutationFn: signOutHere })
    return {
        /** What to say after the sign-out, or null before it. */
        signedOut: signOut.isSuccess ? signedOutText(signOut.data) : null,
        isBusy: signOut.isPending,
        signOut: () => signOut.mutate(),
        reset: signOut.reset,
    }
}
