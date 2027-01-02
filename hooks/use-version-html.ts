import { useQuery } from '@tanstack/react-query'
import { useServerFetch } from '@tinycld/core/client/lib/data-context'
import { refusalOf } from '@tinycld/core/client/lib/server-fetch'
import { type ComparePlan, renderPath } from '../lib/compare-mode'

// A version does not change, but the saved file of now does
const FRESH_MS = 5 * 60 * 1000

/** The HTML of the plan, as the kind of the file type makes it. */
export function useVersionHtml(plan: ComparePlan) {
    const serverFetch = useServerFetch()
    const path = renderPath(plan)
    const { data, error, refetch } = useQuery({
        queryKey: ['drive-version-html', path],
        enabled: plan.previewId !== undefined,
        staleTime: plan.compare === 'current' ? 0 : FRESH_MS,
        retry: false,
        queryFn: async () => {
            const response = await serverFetch(path, { headers: { Accept: 'text/html' } })
            // No kind of the type can show it
            if (response.status === 404) return { html: null, reason: 'This file has no preview.' }
            if (response.ok) return { html: await response.text(), reason: null }
            const refusal = await refusalOf(response, 'The version could not be shown.')
            // The server says why, such as a document that is too large
            if (response.status === 422) return { html: null, reason: refusal.message }
            throw refusal
        },
    })
    return { shown: data, error, retry: () => void refetch() }
}
