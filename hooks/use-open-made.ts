import { useFerrobase } from '@ferrobase/client/react'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { openFile } from '../lib/open-file'
import type { MadeItem } from '../shared/made-item'

/** Opens a file that the server made just now, as a press on its row does. */
export function useOpenMade() {
    const { userId } = useFerrobase()
    const db = useDb()
    return ({ item, ...made }: MadeItem, parent: string | null) =>
        openFile({ ...made, id: item, isFolder: false, parent, ownerId: userId ?? '' }, db)
}
