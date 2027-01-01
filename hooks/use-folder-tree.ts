import { and, eq, isNull } from '@tanstack/db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { useSources } from './use-sources'

const MOST_FOLDERS = 1000

/** The folders of one level of the sidebar: the own top folders with null, else the folders of one folder. */
export function useChildFolders(parent: string | null) {
    const { items } = useSources()
    const { data } = useMyLiveQuery(
        (q, { userId }) =>
            q
                .from({ item: items })
                .where(({ item }) =>
                    and(
                        parent === null
                            ? and(isNull(item.parent), eq(item.owner, userId))
                            : eq(item.parent, parent),
                        eq(item.is_folder, true),
                        isNull(item.trashed_at),
                        isNull(item.attached_to)
                    )
                )
                .orderBy(({ item }) => item.name)
                .orderBy(({ item }) => item.id)
                .limit(MOST_FOLDERS)
                .select(({ item }) => ({ id: item.id, name: item.name })),
        { queryKey: ['drive-folders', parent ?? ''] }
    )
    return data ?? []
}
