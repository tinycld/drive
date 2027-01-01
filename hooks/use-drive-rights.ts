import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { usePkgAccess } from '@tinycld/core/client/lib/use-pkg-access'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import schema from '../schema'

/**
 * What the user can do in drive. Each check of the level of the package is here: a later decision changes it for a
 * guest, whose role of the share then counts. `folder` is the open one, null for My Files.
 */
export function useDriveRights(folder: string | null = null) {
    const canWrite = usePkgAccess('drive') === 'full'
    const here = useFolderRight(folder)
    return { canWrite, canWriteFolder: canWrite && here.canWrite, isKnown: here.isKnown }
}

/**
 * The user owns the folder, or a row of `drive/access` of it gives the right. A person who does not own the folder reads
 * only the own rows and those of the own groups, so each row that the query finds is one of the user.
 */
function useFolderRight(folder: string | null) {
    const { userId } = useFerrobase()
    const items = usePackage('drive').collection(schema.items)
    const access = usePackage('drive').collection(schema.access)
    const { record } = useRecord(items, folder)
    const isOwn = record?.owner === userId
    const isAsked = Boolean(record) && !isOwn
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-folder-right', folder ?? '', isAsked],
        query: q =>
            folder && isAsked
                ? q
                      .from({ grant: access })
                      .where(({ grant }) =>
                          and(
                              eq(grant.item, folder),
                              eq(grant.can_write, true),
                              eq(grant.hidden, false)
                          )
                      )
                : null,
    })
    const isSettled = folder === null || isOwn
    return {
        canWrite: isSettled || (isAsked && (data?.length ?? 0) > 0),
        /** The folder and, for a folder of another person, its rows of access are there. */
        isKnown: isSettled || (isAsked && isReady),
    }
}
