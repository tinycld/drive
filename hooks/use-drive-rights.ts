import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { usePkgAccess } from '@tinycld/core/client/lib/use-pkg-access'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import type { ActionItem } from '../lib/action-item'
import schema from '../schema'

/**
 * What the user can do in drive. Each check of the level of the package is in this file: a later decision changes it for
 * a guest, whose role of the share then counts. `folder` is the open one, null for My Files.
 */
export function useDriveRights(folder: string | null = null) {
    const canWrite = usePkgAccess('drive') === 'full'
    const here = useRowRight(folder)
    return { canWrite, canWriteFolder: canWrite && here.canWrite, isKnown: here.isKnown }
}

/** What the user can do with one item. For a menu that is open: it reads the rows of the item. */
export function useItemRights(item: ActionItem | null) {
    const isFull = usePkgAccess('drive') === 'full'
    const { userId } = useFerrobase()
    const id = item?.id ?? null
    const own = useRowRight(id)
    const above = useRowRight(item?.parent || null)
    const shares = usePackage('drive').collection(schema.shares)
    // Only a share of the item itself with the person can end. One of a group, or of a folder above, cannot
    const { data } = useMyLiveQuery(
        (q, me) =>
            id
                ? q
                      .from({ share: shares })
                      .where(({ share }) => and(eq(share.item, id), eq(share.user, me.userId)))
                : null,
        { queryKey: ['drive-own-share', id ?? ''] }
    )
    // With no item there is no right: `useRowRight(null)` is My Files
    const canWrite = isFull && item !== null
    const isOwn = item !== null && item.ownerId === userId
    return {
        canWrite,
        canEdit: canWrite && (isOwn || own.canWrite),
        canWriteParent: canWrite && above.canWrite,
        isOwn,
        isTreeOwner: own.isTreeOwner,
        ownShare: isOwn ? undefined : data?.[0]?.id,
    }
}

/**
 * The user owns the item, or a row of `drive/access` of it gives the right. A person who does not own the item reads only
 * the own rows and those of the own groups, so each row that the query finds is one of the user. Null is My Files.
 */
export function useRowRight(id: string | null) {
    const { userId } = useFerrobase()
    const items = usePackage('drive').collection(schema.items)
    const access = usePackage('drive').collection(schema.access)
    const { record } = useRecord(items, id)
    const isOwn = record?.owner === userId
    const isAsked = Boolean(record) && !isOwn
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-row-right', id ?? '', isAsked],
        query: q =>
            id && isAsked
                ? q
                      .from({ grant: access })
                      .where(({ grant }) =>
                          and(
                              eq(grant.item, id),
                              eq(grant.can_write, true),
                              eq(grant.hidden, false)
                          )
                      )
                : null,
    })
    const isSettled = id === null || isOwn
    return {
        canWrite: isSettled || (isAsked && (data?.length ?? 0) > 0),
        /** The item is of another person, in a tree of the user. */
        isTreeOwner: isAsked && (data ?? []).some(grant => grant.role === 'owner'),
        /** The item and, for one of another person, its rows of access are there. */
        isKnown: isSettled || (isAsked && isReady),
    }
}
