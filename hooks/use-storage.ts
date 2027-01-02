import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type UploadingFile, useUploadStore } from '@tinycld/core/client/file-viewer/upload-store'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import type { Rpc } from '@tinycld/core/ferrobase-rpc'
import schema from '@tinycld/core/schema'

const isRunning = ({ status }: UploadingFile) => status === 'pending' || status === 'uploading'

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
    // Each file of an upload changes the use. A call for each one counts for the server's limit of messages, which the
    // upload needs, and the limit does not change: one call after the upload
    const isUploading = useUploadStore(s => s.uploadingFiles.some(isRunning))
    const room = useQuery({
        // The counters are live and the free bytes are not: a new use asks again
        queryKey: ['drive-storage-room', used],
        queryFn: async () => ({
            ...(await connection.call('core.storageHeadroom', null)),
            usedThen: used ?? 0,
        }),
        enabled: used !== undefined && !isUploading,
        placeholderData: keepPreviousData,
    })
    // The free bytes of a limit of the organization say nothing about a limit of the person
    const own = room.data?.limited && room.data.scope === 'user' ? room.data : null
    // With the use of the time of the answer, which can be an older one: the sum is the limit
    const limit = own ? own.usedThen + own.availableBytes : null
    return { used, limit }
}
