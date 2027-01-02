import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { usePkgGrant } from '@tinycld/core/client/lib/use-pkg-access'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import type { ActionItem } from '../lib/action-item'
import schema from '../schema'

// Each check of the level of the package is in this file

/**
 * The level of the user in drive. A guest with no row of a level (`shared`) makes no thing of their own, and changes
 * only what a share permits.
 */
export function useDriveLevel() {
    const grant = usePkgGrant('drive')
    const isGuest = grant === 'shared'
    const isFull = grant === 'full'
    return {
        isGuest,
        /** Own things: a copy, a share, a link, a restore and a delete for good */
        canMake: isFull,
        /** The writes that the role of a share can permit */
        canChange: isFull || isGuest,
        /** Where the person starts, and what is above a folder */
        home: isGuest ? ('shared' as const) : ('files' as const),
    }
}

/** What the user can do in drive. `folder` is the open one, null for My Files. */
export function useDriveRights(folder: string | null = null) {
    const level = useDriveLevel()
    const here = useRowRight(folder)
    // A guest writes nothing into the root
    const isClosedRoot = level.isGuest && folder === null
    return {
        ...level,
        canWriteFolder: level.canChange && !isClosedRoot && here.canWrite,
        isKnown: here.isKnown,
    }
}

/** What the user can do with one item. For a menu that is open: it reads the rows of the item. */
export function useItemRights(item: ActionItem | null) {
    const { isGuest, canMake, canChange } = useDriveLevel()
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
    const isThere = item !== null
    // A new item of a guest has the guest as owner only until the server gives it to the owner of the top folder
    const isOwn = isThere && !isGuest && item.ownerId === userId
    const canEdit = isThere && canChange && (isOwn || own.canWrite)
    return {
        canMake: isThere && canMake,
        canChange: isThere && canChange,
        canEdit,
        canWriteParent: isThere && canChange && Boolean(item.parent) && above.canWrite,
        isOwn,
        isTreeOwner: own.isTreeOwner,
        ownShare: isOwn ? undefined : data?.[0]?.id,
    }
}

/**
 * The user owns the item, or a row of `drive/access` of it gives the right. A person who does not own the item reads only
 * the own rows and those of the own groups, so each row that the query finds is one of the user. Null is My Files. For a
 * guest only a row of a share counts, also on an item of their own (`server/guest-share.ts`).
 */
export function useRowRight(id: string | null) {
    const { userId } = useFerrobase()
    const { isGuest } = useDriveLevel()
    const items = usePackage('drive').collection(schema.items)
    const access = usePackage('drive').collection(schema.access)
    const { record } = useRecord(items, id)
    const isOwn = !isGuest && record?.owner === userId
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
    const grants = (data ?? []).filter(grant => !isGuest || Boolean(grant.share))
    const isSettled = id === null || isOwn
    return {
        canWrite: isSettled || (isAsked && grants.length > 0),
        /** The item is of another person, in a tree of the user. */
        isTreeOwner: isAsked && grants.some(grant => grant.role === 'owner'),
        /** The item and, for one of another person, its rows of access are there. */
        isKnown: isSettled || (isAsked && isReady),
    }
}
