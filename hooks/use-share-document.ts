import { useQuery } from '@tanstack/react-query'
import { documentSchema, readShared, type ShareRequest } from '../lib/share-api'

const FRESH_MS = 5_000

/**
 * What the link opens. The page of a folder reads it again at the return of the visitor and at the end of the link. The
 * page of one file has reads of its own, so there this one stays as it is.
 */
export function useShareDocument(token: string, request: ShareRequest) {
    return useQuery({
        queryKey: ['drive.share.document', token],
        queryFn: () => readShared(request, 'document', documentSchema),
        staleTime: ({ state }) =>
            state.data?.isFolder === false ? Number.POSITIVE_INFINITY : FRESH_MS,
        refetchInterval: ({ state }) => {
            const { isFolder, expiresAt } = state.data ?? {}
            if (!isFolder || !expiresAt || state.error) return false
            return Math.max(FRESH_MS, expiresAt - Date.now())
        },
        // Offline, the default waits with no end
        networkMode: 'always',
        retry: false,
        retryOnMount: false,
    })
}
