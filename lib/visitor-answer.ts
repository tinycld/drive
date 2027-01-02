// What the answer of `/share/visitor` means

import type { ShareVisitorAnswer } from '@tinycld/core/client/lib/share-visitor'

interface Own {
    item: string
    isFolder: boolean
    role: string | null
}

type Answer = Pick<ShareVisitorAnswer, 'kind' | 'role'> & { item?: string; isFolder?: boolean }

export async function visitorAnswer(
    response: Response,
    hrefOf: (own: Own) => string
): Promise<ShareVisitorAnswer> {
    // A link that is closed or not there, and too many requests: the page says so, and core must not report a failure
    if ([404, 410, 429].includes(response.status)) {
        return { kind: 'visitor', role: null, href: null }
    }
    if (!response.ok) throw new Error(`the server answered ${response.status}`)
    const { kind, role, item, isFolder = false }: Answer = await response.json()
    const href = item ? hrefOf({ item, isFolder, role }) : null
    return { kind, role, href }
}
