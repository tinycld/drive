import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useQuery } from '@tanstack/react-query'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import type { Rpc } from '@tinycld/core/ferrobase-rpc'
import schema from '@tinycld/core/schema'

/** The bytes that the person stores, and the own limit. Both are undefined or null until they are there. */
export function useStorage() {
    const connection = useFerrobase().connection as Connection<Rpc>
    const counters = usePackage('core').collection(schema.storage_usage)
    const { data, isReady } = useMyLiveQuery(
        (q, { userId }) =>
            q.from({ counter: counters }).where(({ counter }) => eq(counter.user, userId)),
        { queryKey: ['drive-own-storage'] }
    )
    // The limit is of all apps, so the use is too
    const used = isReady ? (data ?? []).reduce((sum, row) => sum + row.bytes, 0) : undefined
    const room = useQuery({
        // The counters are live and the free bytes are not: a new use asks again
        queryKey: ['drive-storage-room', used],
        queryFn: () => connection.call('core.storageHeadroom', null),
        enabled: used !== undefined,
    })
    // The free bytes of a limit of the organization say nothing about a limit of the person
    const own = room.data?.limited && room.data.scope === 'user' ? room.data : null
    const limit = used !== undefined && own ? used + own.availableBytes : null
    return { used, limit }
}
