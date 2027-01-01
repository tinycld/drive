import { useFerrobase, useFerrobaseCollection, usePackage } from '@ferrobase/client/react'
import { ferrobaseSchema } from '@ferrobase/client/schema'
import { and, eq, inArray } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { inAny } from '../lib/in-any'
import { pageOf } from '../lib/page-of'
import schema from '../schema'
import { itemRows } from './item-query'
import type { DriveItem } from './use-folder-items'
import { useSources } from './use-sources'

// The server gives a live query at most 10,000 rows
const MOST_ROWS = 9500
// The server refuses a filter of more than 256 nodes, and each group is one. So each 200 groups have a query of their
// own, and there is a fixed number of queries
const GROUPS_PER_QUERY = 200
const GROUP_QUERIES = 5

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

/** The shares with one person, or those of at most 200 groups. Null asks nothing. */
function useShares(target: { user: string } | { groups: string[] } | null) {
    const sources = useSources()
    const shares = usePackage('drive').collection(schema.shares)
    const { data, isLoading, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-shared', JSON.stringify(target)],
        query: q => {
            if (target === null) return null
            return (
                q
                    .from({ share: shares })
                    .where(({ share }) =>
                        'user' in target
                            ? eq(share.user, target.user)
                            : inAny(target.groups, some => inArray(share.group_id, some))
                    )
                    .orderBy(({ share }) => share.id)
                    // One more, to know if there are more than the list shows
                    .limit(MOST_ROWS + 1)
                    .select(({ share }) => ({
                        item: materialize(
                            itemRows(q, sources)
                                .where(({ item }) => eq(item.id, share.item))
                                .findOne()
                        ),
                    }))
            )
        },
    })
    const rows = data ?? []
    return {
        rows: rows.slice(0, MOST_ROWS),
        isCut: rows.length > MOST_ROWS,
        isLoading: target !== null && isLoading,
        isError: isLoadingError || isCrashed,
    }
}

/** The items that a person shared with the user, or with a group of the user. */
export function useSharedItems(isEnabled: boolean) {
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
    const ofGroups = (number: number) => {
        const some = pageOf(groups, number, GROUPS_PER_QUERY)
        return isEnabled && some.length > 0 ? { groups: some } : null
    }
    const parts = [
        useShares(isEnabled && userId ? { user: userId } : null),
        useShares(ofGroups(0)),
        useShares(ofGroups(1)),
        useShares(ofGroups(2)),
        useShares(ofGroups(3)),
        useShares(ofGroups(4)),
    ]
    return {
        // A share of an own item with an own group is not "with me"
        rows: presentOf(parts.flatMap(part => part.rows)).filter(item => item.ownerId !== userId),
        isCut: parts.some(part => part.isCut),
        isGroupsCut: groups.length > GROUPS_PER_QUERY * GROUP_QUERIES,
        isLoading: parts.some(part => part.isLoading),
        isError: parts.some(part => part.isError),
    }
}

/** The items that the user starred. */
export function useStarredItems(isEnabled: boolean) {
    const sources = useSources()
    const states = usePackage('drive').collection(schema.item_state)
    const { data, isLoading, isLoadingError, isCrashed } = useMyLiveQuery(
        (q, { userId }) => {
            if (!isEnabled) return null
            return (
                q
                    .from({ state: states })
                    .where(({ state }) => and(eq(state.user, userId), eq(state.is_starred, true)))
                    .orderBy(({ state }) => state.id)
                    // One more, to know if there are more than the list shows
                    .limit(MOST_ROWS + 1)
                    .select(({ state }) => ({
                        item: materialize(
                            itemRows(q, sources)
                                .where(({ item }) => eq(item.id, state.item))
                                .findOne()
                        ),
                    }))
            )
        },
        { queryKey: ['drive-starred', isEnabled] }
    )
    const rows = data ?? []
    return {
        rows: presentOf(rows.slice(0, MOST_ROWS)),
        isCut: rows.length > MOST_ROWS,
        isLoading: isEnabled && isLoading,
        isError: isLoadingError || isCrashed,
    }
}
