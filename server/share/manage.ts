// What the owner of an item does with its links. No client writes a link: a rule cannot keep the token random, the
// counts of the server, or a closed link closed. `drive.makeLink` and `drive.invite` make a link with `createLink`
import { newId, type ReadDb, type RpcContext, reject, type Tx } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { newShareToken } from '@tinycld/core/server/sharing/link'
import type { ShareRole } from '@tinycld/drive/shared/roles'
import { isInTrash } from '../tree'

// One answer for an item that does not exist and one that the user does not own
const noItem = () => reject('no_such_item', 'This file does not exist.')
const noLink = () => reject('no_such_link', 'This link does not exist.')

/**
 * As the create rule of a share: the owner of the item, who is no guest. The owner of a folder has no such right for an
 * item of another person in it. A link has no rule, so this is its check.
 */
async function isSharer(db: ReadDb, userId: string, itemId: string) {
    const account = await db.get('users', userId, { fields: ['role'] as const })
    return account?.role !== 'guest' && (await isOwner(db, userId, itemId))
}

async function isOwner(db: ReadDb, userId: string, itemId: string) {
    const account = await db.get('users', userId, { fields: ['disabled'] as const })
    const item = await db.get('drive/items', itemId, { fields: ['owner'] as const })
    return account?.disabled === false && item?.owner === userId
}

/** Refuses a user who may not share the item now. */
export async function requireSharer(db: ReadDb & Pick<Tx, 'sql'>, userId: string, itemId: string) {
    if (!(await isSharer(db, userId, itemId))) throw noItem()
    if (await isInTrash(db, itemId)) {
        throw reject('item_in_trash', 'You cannot share a file that is in the trash.')
    }
}

/** A folder has no comments and no editor, so a visitor of it only reads. */
async function isFolder(db: ReadDb, itemId: string) {
    const item = await db.get('drive/items', itemId, { fields: ['is_folder'] as const })
    return Boolean(item?.is_folder)
}

// The end of the year 9999, which is the last date that the database holds
const LATEST_END = 253_402_300_799_999

function requireLater(expiresAt: number | null | undefined) {
    if (expiresAt && expiresAt > LATEST_END) {
        throw reject('bad_expiry', 'The end of the link is too far in the future.', {
            field: 'expiresAt',
        })
    }
    if (expiresAt && expiresAt <= Date.now()) {
        throw reject('bad_expiry', 'The end of the link must be in the future.', {
            field: 'expiresAt',
        })
    }
}

export interface NewLink {
    item: string
    role: ShareRole
    expiresAt?: number | null
    /** The owner of the item, who `requireSharer` checked. */
    by: string
}

/** A new link. A link of a folder is a viewer link, whatever role was asked for. */
export async function createLink(tx: Tx, { item, role, expiresAt = null, by }: NewLink) {
    requireLater(expiresAt)
    const id = newId()
    const token = newShareToken()
    await tx.create('drive/share_links', {
        id,
        token,
        role: (await isFolder(tx, item)) ? 'viewer' : role,
        is_active: true,
        expires_at: expiresAt,
        item,
        created_by: by,
        owner: by,
    })
    return { link: id, token }
}

export async function makeLink({ admin, user }: RpcContext, input: Omit<NewLink, 'by'>) {
    const { db } = admin
    await requirePackageWrite({ db, reject }, user, 'drive')
    return db.transaction(async tx => {
        await requireSharer(tx, user.id, input.item)
        return createLink(tx, { ...input, by: user.id })
    })
}

export interface LinkChange {
    link: string
    role?: ShareRole
    /** Null: the link has no end. */
    expiresAt?: number | null
    isActive?: boolean
}

/**
 * Changes a link, also of an item in the trash, so that the owner can close it. A closed link stays closed: a person who
 * closed it must not get it back by a later write of an old screen.
 */
export async function changeLink({ admin, user }: RpcContext, change: LinkChange) {
    const { db } = admin
    const { link: id, role, expiresAt, isActive } = change
    // The owner can always end a link: with less access to the package, and as a guest
    const isClose = isActive === false && role === undefined && expiresAt === undefined
    if (!isClose) await requirePackageWrite({ db, reject }, user, 'drive')
    const mayChange = isClose ? isOwner : isSharer
    await db.transaction(async tx => {
        const link = await tx.get('drive/share_links', id, {
            fields: ['item', 'is_active'] as const,
        })
        if (link === null || !(await mayChange(tx, user.id, link.item))) throw noLink()
        if (!link.is_active) {
            const isNothing = role === undefined && expiresAt === undefined && !isActive
            if (isNothing) return null
            throw reject('link_closed', 'This link is closed. Make a new one.')
        }
        requireLater(expiresAt)
        if (role && role !== 'viewer' && (await isFolder(tx, link.item))) {
            throw reject('folder_link_viewer', 'A link to a folder can only view.', {
                field: 'role',
            })
        }
        await tx.update('drive/share_links', id, {
            ...(role && { role }),
            ...(expiresAt !== undefined && { expires_at: expiresAt }),
            ...(isActive !== undefined && { is_active: isActive }),
        })
        return null
    })
    return {}
}
