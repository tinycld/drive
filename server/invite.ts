// `drive.invite`: a share for each address of a person with an account, and a share link by mail for each other address.
// The answer is the same for both, and the mails go from jobs, so neither says which address has an account
import {
    type Db,
    jobs,
    log,
    mail,
    newId,
    publicUrl,
    type RpcContext,
    reject,
} from 'ferrobase:server'
import { isDemoUser } from '@tinycld/core/server/demo'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { newShareToken } from '@tinycld/core/server/sharing/link'
import type { ShareRole } from '@tinycld/drive/shared/roles'
import { z } from 'zod'
import { inviteMail } from './invite-mail'
import { isInTrash } from './tree'

const MAIL = 'drive.invite-mail'
// The mail limit of a package is 30 mails a minute, so the mails of one user can all go out in the window
const ADDRESSES_AT_MOST = 300
const ADDRESSES_WINDOW_MS = 10 * 60 * 1000
// The window of the mail limit of the server
const MAIL_DELAY_MS = 60 * 1000

export interface InviteInput {
    item: string
    emails: string[]
    role: ShareRole
    message: string
}

// One answer for an item that does not exist and one that the user does not own
const noItem = () => reject('no_such_item', 'This file does not exist.')

/** As the create rule of a share: the owner of the item, who is no guest. A link has no rule, so this is its check. */
async function requireSharer(db: Db, userId: string, itemId: string) {
    const account = await db.get('users', userId, { fields: ['role', 'disabled'] as const })
    const item = await db.get('drive/items', itemId, { fields: ['owner'] as const })
    const isAllowed = account?.disabled === false && account.role !== 'guest'
    if (!isAllowed || item?.owner !== userId) throw noItem()
    if (await isInTrash(db, itemId)) {
        throw reject('item_in_trash', 'You cannot share a file that is in the trash.')
    }
}

async function personOf(db: Db, email: string) {
    const [person] = await db.find('users', {
        where: { email: { _eq: email }, disabled: { _eq: false }, deleted: { _eq: false } },
        fields: [] as const,
        limit: 1,
    })
    return person?.id ?? null
}

async function hasShare(db: Db, item: string, user: string) {
    const found = await db.find('drive/shares', {
        where: { item: { _eq: item }, user: { _eq: user } },
        fields: [] as const,
        limit: 1,
    })
    return found.length > 0
}

export async function inviteTo(ctx: RpcContext, input: InviteInput) {
    const { user } = ctx
    const { db } = ctx.admin
    const { item, role, message } = input
    await requirePackageWrite({ db, reject }, user, 'drive')
    await requireSharer(db, user.id, item)
    const addresses = new Set(input.emails.map(address => address.toLowerCase()))
    const hit = await ctx.limit({
        key: `drive.invite:${user.id}`,
        max: ADDRESSES_AT_MOST,
        windowMs: ADDRESSES_WINDOW_MS,
        cost: addresses.size,
    })
    if (!hit.allowed) {
        throw reject('too_many_requests', 'You sent too many invitations. Try again later.')
    }

    const people: string[] = []
    const others: string[] = []
    for (const email of addresses) {
        const person = await personOf(db, email)
        if (person === null) others.push(email)
        // The owner needs no share
        else if (person !== user.id && !(await hasShare(db, item, person))) people.push(person)
    }

    const isSilent = await isDemoUser(db, user.id)
    await db.transaction(async tx => {
        for (const person of people) {
            // As the caller: the rules and the hooks of a share are the check
            const share = { item, user: person, role }
            await tx.as(user).create('drive/shares', share)
        }
        for (const address of others) {
            const id = newId()
            await tx.create('drive/share_links', {
                id,
                token: newShareToken(),
                role,
                is_active: true,
                item,
                created_by: user.id,
                owner: user.id,
            })
            if (!isSilent) await jobs.enqueue(MAIL, { link: id, to: address, message })
        }
        return null
    })
    return {}
}

const mailArgs = z.object({ link: z.string().min(1), to: z.email(), message: z.string() })

const codeOf = (error: unknown) => (error instanceof Error && 'code' in error ? error.code : null)

// A stop of the server between the send and the end of the job sends the mail a second time
jobs.define<z.infer<typeof mailArgs>>(
    MAIL,
    async ({ payload, db }) => {
        const { link: id, to, message } = mailArgs.parse(payload)
        const link = await db.get('drive/share_links', id, {
            fields: ['item', 'owner', 'token', 'is_active'] as const,
        })
        if (!link?.is_active || !link.owner || (await isInTrash(db, link.item))) return
        const item = await db.get('drive/items', link.item, { fields: ['name'] as const })
        const sender = await db.get('users', link.owner, { fields: ['name'] as const })
        if (!item || !sender || (await isDemoUser(db, link.owner))) return
        const url = `${publicUrl()}p/drive/share/${link.token}`
        const content = inviteMail({ sender: sender.name, item: item.name, message, link: url })
        try {
            await mail.send({ to, ...content })
        } catch (error) {
            const code = codeOf(error)
            // A wait for the limit is no try: many mails can wait for longer than the tries of one job
            if (code === 'rate_limited') {
                await jobs.enqueue(MAIL, payload, { delay: MAIL_DELAY_MS })
                return
            }
            // No later run can send to this address. Each other failure runs the job again
            if (code !== 'invalid_email' && code !== 'mail_refused') throw error
            log.warn('drive.invite', 'the mail of an invitation was refused', { link: id, code })
        }
        // The tries of a mail server that is down go over more than an hour
    },
    { attempts: 12 }
)
