// Public: a copy of a file

import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { Rpc } from '../ferrobase-rpc'

export interface ItemCopy {
    item: string
    name: string
    /** The folder of the copy, or null for My Files */
    parent: string | null
}

/** The copy is a new file of the person. The answer is a `MadeItem` (`shared/made-item`). */
export function useCopyItem() {
    const { connection: given } = useFerrobase()
    const connection = given as Connection<Rpc>
    return useMutation({
        mutationFn: (copy: ItemCopy) => connection.call('drive.copyItem', { ...copy }),
    })
}
