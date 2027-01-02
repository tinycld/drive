// Whether the preview of the file of a link can load now: the document says when each place of the link is taken

import { useQueryClient } from '@tanstack/react-query'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useState } from 'react'
import {
    documentSchema,
    readShared,
    type SharedDocument,
    type ShareRequest,
} from '../lib/share-api'

export function useBusyPreview(token: string, request: ShareRequest, first: SharedDocument) {
    const [isBusy, setBusy] = useState(Boolean(first.isBusy))
    const queryClient = useQueryClient()
    const again = useMutation({
        mutationFn: () => readShared(request, 'document', documentSchema),
        onSuccess: read => setBusy(Boolean(read.isBusy)),
        // The page then reads the link, and shows what happened to it
        onError: () => void queryClient.invalidateQueries({ queryKey: ['drive.share', token] }),
    })
    return { isBusy, retry: () => again.mutate() }
}
