import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { accessChunks } from '../lib/access-chunks'
import { inAny } from '../lib/in-any'
import schema from '../schema'
import { useDriveLevel } from './use-drive-rights'
import type { DriveItem } from './use-items'
import { useItemsAccess } from './use-items-access'

function useOwnSharesOf(ids: string[]) {
    const shares = usePackage('drive').collection(schema.shares)
    const { userId } = useFerrobase()
    return useLiveQuery({
        queryKey: ['drive-own-shares', userId ?? '', ids.join()],
        query: q =>
            ids.length === 0 || !userId
                ? null
                : q.from({ share: shares }).where(({ share }) =>
                      and(
                          inAny(ids, some => inArray(share.item, some)),
                          eq(share.user, userId)
                      )
                  ),
    })
}

/** The shares of the items with the user, of at most 1,000 items. */
function useOwnShares(ids: string[]) {
    const { chunks } = accessChunks([...ids].sort())
    const parts = [
        useOwnSharesOf(chunks[0] ?? []),
        useOwnSharesOf(chunks[1] ?? []),
        useOwnSharesOf(chunks[2] ?? []),
        useOwnSharesOf(chunks[3] ?? []),
        useOwnSharesOf(chunks[4] ?? []),
    ]
    return parts.flatMap(part => part.data ?? [])
}

/** What the user can do with all the selected items. An action that one item does not permit is not there. */
export function useSelectionRights(items: readonly DriveItem[]) {
    const { isGuest, canMake, canChange } = useDriveLevel()
    const { userId } = useFerrobase()
    // For a guest only a share gives a right, also on an item that has them as owner for a moment
    const isOwn = (item: DriveItem) => !isGuest && item.ownerId === userId
    const others = items.filter(item => !isOwn(item)).map(item => item.id)
    const { writable, treeOwned, shared } = useItemsAccess(others)
    const shares = useOwnShares(others)

    // Only a share of an item itself with the person can end
    const shareOf = new Map(shares.map(share => [share.item, share.id]))
    const shareIds = items.flatMap(item => {
        const share = isOwn(item) ? undefined : shareOf.get(item.id)
        return share ? [share] : []
    })
    return {
        canMake,
        canStar: canChange && (!isGuest || items.every(item => shared.has(item.id))),
        canEdit: canChange && items.every(item => isOwn(item) || writable.has(item.id)),
        /** Each item is of the user, or is in a tree of the user. */
        isTreeOwner: items.every(item => isOwn(item) || treeOwned.has(item.id)),
        shareIds: items.length > 0 && shareIds.length === items.length ? shareIds : null,
        treeOwned,
    }
}
