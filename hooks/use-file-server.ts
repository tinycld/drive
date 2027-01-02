import { useAuth } from '@tinycld/core/client/lib/auth'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { getResolvedAddress } from '@tinycld/core/client/lib/server-address'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { One } from 'one'

/** The folder that a file client opens over WebDAV. `server/dav.ts` names the part `drive`. */
export function useFileServer() {
    const { user } = useAuth()
    const address = `${getResolvedAddress() ?? ''}/dav/files/${user.id}/drive/`
    const copy = useMutation({
        mutationFn: async () => {
            if (await One.Clipboard.setString(address)) return
            throw new UserError('The address was not copied. Select it and copy it yourself.')
        },
    })
    return { address, isCopied: copy.isSuccess, copy: () => copy.mutate() }
}
