import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import type { CreateShareLinkRequest, ShareLinkResponse } from '@tinycld/app-generated/drive-api'
import { addDays } from '@tinycld/core/lib/dates'
import { captureException } from '@tinycld/core/lib/errors'
import { useMutation } from '@tinycld/core/lib/mutations'
import { pb, useStore } from '@tinycld/core/lib/pocketbase'
import { useEffect } from 'react'
import { notifyWriteFailed } from '../lib/notify-write-failed'

/** Days from now that a link stays open. 0 is "never expires". */
export type ShareLinkExpiryDays = 0 | 7 | 30 | 90

export const SHARE_LINK_EXPIRY_OPTIONS: { value: ShareLinkExpiryDays; label: string }[] = [
    { value: 7, label: 'In 7 days' },
    { value: 30, label: 'In 30 days' },
    { value: 90, label: 'In 90 days' },
    { value: 0, label: 'Never' },
]

function expiryFromDays(days: ShareLinkExpiryDays): string {
    if (days === 0) return ''
    return addDays(new Date(), days).toISOString()
}

/**
 * The public link of one drive item, and the writes on it. Only the item's
 * owner can read the row, so the link is undefined for everybody else. Give an
 * empty itemId while the link is not on screen.
 */
export function useShareLink(itemId: string) {
    const [linksCollection] = useStore('drive_share_links')

    const { data: activeLink } = useLiveQuery({
        query: query => {
            if (!itemId) return null
            return query
                .from({ link: linksCollection })
                .where(({ link }) => and(eq(link.item, itemId), eq(link.is_active, true)))
                .findOne()
        },
    })

    // The server writes download_count and last_accessed_at with one SQL
    // statement each (see server/share_link_counters.go), so no realtime event
    // carries them. Read the row again each time a caller starts to show it.
    useEffect(() => {
        if (!itemId) return
        linksCollection
            .reload()
            .catch(err => captureException('drive.share_link.refresh', err, { itemId }))
    }, [itemId, linksCollection])

    // The token must come from the server, so the row is not inserted here.
    // The reload lands the new row without a wait for its realtime event.
    const createMutation = useMutation({
        mutationFn: async () => {
            const created: ShareLinkResponse = await pb.send('/api/drive/share-link', {
                method: 'POST',
                body: { item_id: itemId, role: 'viewer' } satisfies CreateShareLinkRequest,
            })
            await linksCollection.reload()
            return created
        },
        onError: err => notifyWriteFailed('drive.share_link.create', 'Link not created', err),
    })

    const revokeMutation = useMutation({
        mutationFn: function* (linkId: string) {
            yield linksCollection.update(linkId, draft => {
                draft.is_active = false
            })
        },
        onError: err => notifyWriteFailed('drive.share_link.revoke', 'Link not revoked', err),
    })

    const expiryMutation = useMutation({
        mutationFn: function* ({ linkId, days }: { linkId: string; days: ShareLinkExpiryDays }) {
            yield linksCollection.update(linkId, draft => {
                draft.expires_at = expiryFromDays(days)
            })
        },
        onError: err => notifyWriteFailed('drive.share_link.expiry', 'Expiry not changed', err),
    })

    return {
        activeLink,
        isCreating: createMutation.isPending,
        createLink: () => createMutation.mutateAsync(),
        revokeLink: (linkId: string) => revokeMutation.mutate(linkId),
        setExpiry: (linkId: string, days: ShareLinkExpiryDays) =>
            expiryMutation.mutate({ linkId, days }),
    }
}
