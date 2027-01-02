import { and, eq, isNull } from '@tanstack/db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { useSources } from './use-sources'

/**
 * The user has an item in My Files. A person who was a member and is a guest now keeps the items of that time, and My
 * Files is the only list of them. `isAsked` is false for each other person, who has My Files also when it is empty.
 */
export function useHasOwnFiles(isAsked: boolean) {
    const { items } = useSources()
    const { data, isReady } = useMyLiveQuery(
        (q, { userId }) =>
            isAsked
                ? q
                      .from({ item: items })
                      .where(({ item }) =>
                          and(
                              eq(item.owner, userId),
                              isNull(item.parent),
                              isNull(item.trashed_at),
                              isNull(item.attached_to)
                          )
                      )
                      .orderBy(({ item }) => item.id)
                      .limit(1)
                      .select(({ item }) => ({ id: item.id }))
                : null,
        { queryKey: ['drive-own-files', isAsked] }
    )
    return { hasOwnFiles: (data?.length ?? 0) > 0, isReady: !isAsked || isReady }
}
