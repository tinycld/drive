// Public: a version that the person asks for

import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { Rpc } from '../ferrobase-rpc'

export function useSaveVersion() {
    const { connection: given } = useFerrobase()
    const connection = given as Connection<Rpc>
    return useMutation({
        mutationFn: ({ itemId, label }: { itemId: string; label?: string }) =>
            connection.call('drive.snapshot', { item: itemId, label }),
    })
}
