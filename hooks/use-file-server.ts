import { useAuth } from '@tinycld/core/client/lib/auth'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { getResolvedAddress } from '@tinycld/core/client/lib/server-address'
import { useDebouncedValue } from '@tinycld/core/client/lib/use-debounced-value'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { One } from 'one'

const COPIED_MS = 2000

/**
 * The folder that a file client opens over WebDAV. `server/dav.ts` names the part `drive`. The address is null when the
 * app knows no server, as a path alone opens nothing.
 */
export function useFileServer() {
    const { user } = useAuth()
    const origin = getResolvedAddress()
    const address = origin ? `${origin}/dav/files/${user.id}/drive/` : null
    const copy = useMutation({
        mutationFn: async (text: string) => {
            if (await One.Clipboard.setString(text)) return
            throw new UserError('The address was not copied. Select it and copy it yourself.')
        },
    })
    // The time of the last copy, which is old after a short time
    const oldCopy = useDebouncedValue(copy.submittedAt, COPIED_MS)
    return {
        address,
        isCopied: copy.isSuccess && copy.submittedAt !== oldCopy,
        copy: (text: string) => copy.mutate(text),
    }
}
