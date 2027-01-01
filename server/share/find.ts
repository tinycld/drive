// What a link is, and which files it opens. A visitor has no user, so each read here has full authority: the checks of
// this file are the access. Each public route finds its link and its files here, and nowhere else.
import { log, type ReadDb, type Tx } from 'ferrobase:server'
import type { FindSharedFile } from '@tinycld/core/server/sharing/file-ticket'
import type { FindShareLink, ShareLinkKey } from '@tinycld/core/server/sharing/link'
import { shareOwnerCanHold } from '@tinycld/core/server/sharing/owner'
import { isInTrash, placeOf } from '../tree'

export type ShareDb = ReadDb & Pick<Tx, 'sql'>

const LINK_FIELDS = ['token', 'role', 'is_active', 'expires_at', 'item', 'owner'] as const

async function rowOf(db: ReadDb, key: ShareLinkKey) {
    const where = 'token' in key ? { token: { _eq: key.token } } : { id: { _eq: key.id } }
    const [row] = await db.find('drive/share_links', { where, fields: LINK_FIELDS, limit: 1 })
    return row ?? null
}

/** No link for an item in the trash, or one that is not complete: the answer is that of a token with no link. */
export const findLinkIn =
    (db: ShareDb): FindShareLink =>
    async key => {
        const row = await rowOf(db, key)
        if (row === null || (await isInTrash(db, row.item))) return null
        return {
            id: row.id,
            token: row.token,
            role: row.role,
            isActive: row.is_active,
            expiresAt: row.expires_at,
            target: row.item,
            // A link of a guest or of a disabled person is closed: nobody else can see or close it
            ownerCanHold: () => shareOwnerCanHold({ db, log }, row.owner, 'drive.share'),
        }
    }

/**
 * The record is the item of the link, is in that folder at any depth, or is attached to such an item, and nothing above
 * it is in the trash. The tree of now decides.
 */
export async function isInLink(db: ShareDb, target: string, record: string) {
    const place = await placeOf(db, record, { viaDocument: true, root: target })
    return place.isBelowRoot === true && place.trashRoot === null
}

export const findFileIn =
    (db: ShareDb): FindSharedFile =>
    async (link, record) => {
        if (!(await isInLink(db, link.target, record))) return null
        const item = await db.get('drive/items', record, {
            fields: ['file', 'name', 'is_folder'] as const,
        })
        return item?.file && !item.is_folder ? { id: item.file, name: item.name } : null
    }
