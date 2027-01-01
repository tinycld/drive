import { useFerrobase, useFerrobaseCollection, usePackage } from '@ferrobase/client/react'
import { ferrobaseSchema } from '@ferrobase/client/schema'
import { and, eq, inArray, or } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { inAny } from '../lib/in-any'
import schema from '../schema'
import { itemRows } from './item-query'
import type { DriveItem } from './use-folder-items'
import { useSources } from './use-sources'

// The server gives a live query at most 10,000 rows
const MOST_ROWS = 9500

/** The items of the rows that name one, such as shares. An item in the trash, or one that is gone, is not in the list. */
function presentOf<Item extends Pick<DriveItem, 'id' | 'trashedAt'>>(
    rows: readonly { item: Item | undefined }[]
) {
    const found = new Map<string, Item>()
    for (const { item } of rows) {
        if (item && item.trashedAt == null) found.set(item.id, item)
    }
    return [...found.values()]
}

/** The items that a person shared with the user, or with a group of the user. */
export function useSharedItems(isEnabled: boolean) {
    const sources = useSources()
    const shares = usePackage('drive').collection(schema.shares)
    const memberships = useFerrobaseCollection({ collection: ferrobaseSchema.group_members })
    const { userId } = useFerrobase()
    const { data: mine } = useMyLiveQuery(
        (q, me) =>
            isEnabled
                ? q
                      .from({ membership: memberships })
                      .where(({ membership }) => eq(membership.user, me.userId))
                : null,
        { queryKey: ['drive-my-groups', isEnabled] }
    )
    const groups = (mine ?? []).map(membership => membership.group_id).sort()
    const { data, isLoading, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-shared', userId, isEnabled, groups.join()],
        query: q => {
            if (!isEnabled || !userId) return null
            return q
                .from({ share: shares })
                .where(({ share }) =>
                    groups.length === 0
                        ? eq(share.user, userId)
                        : or(
                              eq(share.user, userId),
                              inAny(groups, some => inArray(share.group_id, some))
                          )
                )
                .orderBy(({ share }) => share.id)
                .limit(MOST_ROWS)
                .select(({ share }) => ({
                    item: materialize(
                        itemRows(q, sources)
                            .where(({ item }) => eq(item.id, share.item))
                            .findOne()
                    ),
                }))
        },
    })
    return {
        // A share of an own item with an own group is not "with me"
        rows: presentOf(data ?? []).filter(item => item.ownerId !== userId),
        isLoading: isEnabled && isLoading,
        isError: isLoadingError || isCrashed,
    }
}

/** The items that the user starred. */
export function useStarredItems(isEnabled: boolean) {
    const sources = useSources()
    const states = usePackage('drive').collection(schema.item_state)
    const { data, isLoading, isLoadingError, isCrashed } = useMyLiveQuery(
        (q, { userId }) => {
            if (!isEnabled) return null
            return q
                .from({ state: states })
                .where(({ state }) => and(eq(state.user, userId), eq(state.is_starred, true)))
                .orderBy(({ state }) => state.id)
                .limit(MOST_ROWS)
                .select(({ state }) => ({
                    item: materialize(
                        itemRows(q, sources)
                            .where(({ item }) => eq(item.id, state.item))
                            .findOne()
                    ),
                }))
        },
        { queryKey: ['drive-starred', isEnabled] }
    )
    return {
        rows: presentOf(data ?? []),
        isLoading: isEnabled && isLoading,
        isError: isLoadingError || isCrashed,
    }
}
