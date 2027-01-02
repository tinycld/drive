import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { usePickFiles } from '@tinycld/core/client/file-viewer/use-pick-files'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { useFiles } from '@tinycld/core/client/lib/use-files'
import type { Rpc } from '../ferrobase-rpc'

/** Puts a picked file in the place of the content of an item. The content of before stays as a version. */
export function useUploadVersion() {
    const connection = useFerrobase().connection as Connection<Rpc>
    const { pickFiles } = usePickFiles()
    const { uploadFile } = useFiles()
    const replace = useMutation({
        mutationFn: async ({
            item,
            picking,
        }: {
            item: string
            picking: ReturnType<typeof pickFiles>
        }) => {
            const [picked] = await picking
            if (!picked) return false
            const { id } = await uploadFile(picked.file)
            await connection.call('drive.replaceFile', { item, file: id })
            return true
        },
        onSuccess: isReplaced => {
            if (!isReplaced) return
            useToastStore.getState().addToast({
                title: 'New version uploaded',
                variant: 'success',
                duration: 4000,
            })
        },
    })
    // The picker opens in the press itself: a browser permits it at no other time
    return (item: string) => replace.mutate({ item, picking: pickFiles({ multiple: false }) })
}
