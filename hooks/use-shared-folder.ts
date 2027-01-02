// The list of a folder of a link, page by page. It is not live: it loads again when the visitor comes back to the page

import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { listSchema, readShared, type ShareRequest } from '../lib/share-api'

type After = { name: string; id: string } | null

export function useSharedFolder(token: string, request: ShareRequest, folder: string) {
    const query = useInfiniteQuery({
        queryKey: ['drive.share.children', token, folder],
        initialPageParam: null as After,
        queryFn: ({ pageParam }) => {
            const params = new URLSearchParams()
            if (folder) params.set('folder', folder)
            if (pageParam) {
                params.set('name', pageParam.name)
                params.set('after', pageParam.id)
            }
            return readShared(request, `children?${params}`, listSchema)
        },
        getNextPageParam: last => last.next,
        // The heading stays while another folder loads, and takes the focus when it has its new name
        placeholderData: keepPreviousData,
        networkMode: 'always',
        retry: false,
        retryOnMount: false,
    })
    const first = query.data?.pages[0]
    return {
        folder: first?.folder ?? null,
        path: first?.path ?? [],
        items: query.data?.pages.flatMap(page => page.items) ?? [],
        hasMore: query.hasNextPage,
        isLoadingMore: query.isFetchingNextPage,
        loadMore: () => void query.fetchNextPage(),
        error: query.error,
        reload: () => void query.refetch(),
    }
}

export type SharedList = ReturnType<typeof useSharedFolder>
