// Why a folder in the picker of a rule cannot be chosen: a rule moves a file only into a folder that the user can write

import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import type { PickerReasons, PickerUse } from '@tinycld/core/client/lib/automation/record-pickers'
import schema from '../schema'
import { useDriveLevel } from './use-drive-rights'
import { useItemsAccess } from './use-items-access'

const VIEW_ONLY = 'You can only view this folder.'

/** The hook `useReasons` of the picker of `drive/items`. A condition takes each folder that the user reads. */
export function useFolderReasons(ids: readonly string[], use: PickerUse): PickerReasons | null {
    const { userId } = useFerrobase()
    const { isGuest } = useDriveLevel()
    const items = usePackage('drive').collection(schema.items)
    const asked = use === 'action' ? [...ids] : []
    const { data, isReady, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-folder-owners', asked.join()],
        query: q =>
            asked.length > 0
                ? q.from({ item: items }).where(({ item }) => inArray(item.id, asked))
                : null,
    })
    // The same test as `canEdit` of a selection: own, or a row of `drive/access` with the right
    const others = (data ?? []).filter(item => isGuest || item.owner !== userId)
    const access = useItemsAccess(others.map(item => item.id))
    if (asked.length === 0) return {}
    // With no answer, the save still refuses
    if (isLoadingError || isCrashed || access.isError) return {}
    if (!isReady || !access.isReady) return null
    const refused = others.filter(item => !access.writable.has(item.id))
    return Object.fromEntries(refused.map(item => [item.id, VIEW_ONLY]))
}
