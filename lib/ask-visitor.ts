import { currentDb } from '@tinycld/core/client/lib/data'
import type { ShareVisitorAnswer } from '@tinycld/core/client/lib/share-visitor'
import { SHARE_API } from './share-api'
import { ownItemHref } from './share-routing'

type Answer = Pick<ShareVisitorAnswer, 'kind' | 'role'> & { item?: string; isFolder?: boolean }

/** The question of `useShareVisitor`, as the signed-in user. The public page has no `DataProvider`. */
export async function askVisitor(token: string): Promise<ShareVisitorAnswer> {
    const db = currentDb()
    if (db === null) throw new Error('nobody is signed in')
    const response = await db.fetch(`${SHARE_API}/visitor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
    })
    if (!response.ok) throw new Error(`the server answered ${response.status}`)
    const { kind, role, item, isFolder = false }: Answer = await response.json()
    const href = item ? ownItemHref({ item, isFolder, role }) : null
    return { kind, role, href }
}
