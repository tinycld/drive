// The sign-out on the page of a link, which has no other way to end the session of the device

import { useMutation } from '@tinycld/core/client/lib/mutations'
import { currentSession, signOutOf } from '@tinycld/core/client/lib/session'
import { UserError } from '@tinycld/core/client/lib/user-error'

/** A sign-in that comes before the answer of the server would stop the sign-out there, so this waits for it. */
export async function signOutHere() {
    const session = currentSession()
    if (session === null) return
    const { isEnded } = await signOutOf(session.auth)
    if (!(await isEnded)) {
        throw new UserError('You are signed out on this device. The server did not confirm it.')
    }
}

export function useSignOut() {
    const signOut = useMutation({ mutationFn: signOutHere })
    return {
        isSignedOut: signOut.isSuccess,
        isBusy: signOut.isPending,
        signOut: () => signOut.mutate(),
        reset: signOut.reset,
    }
}
