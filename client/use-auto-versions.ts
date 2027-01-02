// Public: if drive keeps versions of one file by itself

import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useAutoVersionsDefault } from '../hooks/use-auto-versions-default'
import { useDriveRights } from '../hooks/use-drive-rights'
import { useItemRecord } from '../hooks/use-item-record'
import schema from '../schema'

/** The choice of the file, else the setting of the organization. A change stores a choice, so it stays. */
export function useAutoVersions(itemId: string) {
    const items = usePackage('drive').collection(schema.items)
    const { record } = useItemRecord(itemId)
    const byDefault = useAutoVersionsDefault()
    const { canWriteFolder } = useDriveRights(itemId)
    const own = record?.auto_versions
    const isOn = own === 'on' || (own !== 'off' && byDefault.isOn)
    const save = useMutation({
        mutationFn: (choice: 'on' | 'off') =>
            items.update(itemId, draft => {
                draft.auto_versions = choice
            }),
    })
    return {
        isOn,
        canChange: record !== undefined && !record.trashed_at && canWriteFolder,
        toggle: () => save.mutate(isOn ? 'off' : 'on'),
    }
}
