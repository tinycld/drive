import { usePackage } from '@ferrobase/client/react'
import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { shareProgressText } from '../lib/share-progress'
import schema from '../schema'
import type { ShareRole } from '../shared/roles'

/** The shares of an item, and who reaches it through a folder above. */
export function useShares(itemId: string) {
    const shares = usePackage('drive').collection(schema.shares)
    const access = usePackage('drive').collection(schema.access)
    const direct = useLiveQuery({
        queryKey: ['drive-item-shares', itemId],
        query: q => q.from({ share: shares }).where(({ share }) => eq(share.item, itemId)),
    })
    const reach = useLiveQuery({
        queryKey: ['drive-item-access', itemId],
        query: q =>
            q
                .from({ grant: access })
                .where(({ grant }) => and(eq(grant.item, itemId), eq(grant.hidden, false))),
    })
    const rows = direct.data ?? []
    const own = new Set(rows.map(share => share.id))

    const change = useMutation({
        mutationFn: ({ id, role }: { id: string; role: ShareRole }) =>
            shares.update(id, draft => {
                draft.role = role
            }),
    })
    const remove = useMutation({ mutationFn: (id: string) => shares.delete(id) })

    return {
        /** The shares with a person. A group has its own part. */
        people: rows.flatMap(({ id, user, role, spread_at }) =>
            user ? [{ id, user, role, progress: shareProgressText(spread_at) }] : []
        ),
        /** A row of access that a share of this item did not give. */
        inherited: (reach.data ?? []).flatMap(grant =>
            grant.share && !own.has(grant.share) && direct.isReady
                ? [{ id: grant.id, share: grant.share, user: grant.user, group: grant.group_id }]
                : []
        ),
        isError: direct.isLoadingError || direct.isCrashed,
        changeRole: (id: string, role: ShareRole) => change.mutate({ id, role }),
        remove: (id: string) => remove.mutate(id),
    }
}
