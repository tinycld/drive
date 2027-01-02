// A visitor of a commentor or editor link signs in with a code by email and gets the role of the link on the item, by a
// share. The close or the end of the link does not end that share. The code, the user and the session are of Ferrobase
import {
    codes,
    type Db,
    kv,
    log,
    type ReadDb,
    type RouteContext,
    routes,
    type Tx,
} from 'ferrobase:server'
import { isDemoUser } from '@tinycld/core/server/demo'
import { allowRequest, tooManyRequests } from '@tinycld/core/server/rate-limit'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import type { CheckedShareLink } from '@tinycld/core/server/sharing/link'
import { type ShareRole, strongestRole } from '@tinycld/drive/shared/roles'
import { z } from 'zod'
import { codeMail } from './code-mail'
import { bodyOf, notFound, withSession } from './session'

const CODE_MS = 15 * 60_000
// The window of the limits of Ferrobase on codes
const SERVER_WINDOW_MS = 15 * 60_000

const failed = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status })

const badRequest = () => failed(400, 'invalid_request', 'Send a correct email address.')

const noSignIn = () => failed(400, 'no_sign_in', 'This link does not need a sign-in.')

// One answer for a wrong, an ended and a used code, a code of another link, and a disabled user
const invalidCode = () =>
    failed(400, 'invalid_code', 'This code is not valid or has ended. Ask for a new one.')

// Only the person who reads the mailbox sees this answer
const fullSignIn = () => failed(403, 'full_sign_in', 'Sign in with your account to open this file.')

const badName = () =>
    failed(400, 'invalid_name', 'Write a name of 200 characters or less, with no hidden character.')

// The message of the seat rule is for the people of the organization, so the visitor does not get it
const noSeat = () =>
    failed(
        403,
        'no_seat',
        'This organization has no place for a new guest. Tell the person who sent the link.'
    )

const addressInUse = () =>
    failed(
        409,
        'address_in_use',
        'This email address cannot sign in here. Tell the person who sent the link.'
    )

// Not `tooManyRequests` of core: this wait is long, and its text must say how long
const tooMany = () =>
    Response.json(
        {
            error: {
                code: 'too_many_requests',
                message: 'Too many codes or tries. Wait 15 minutes and try again.',
            },
        },
        { status: 429, headers: { 'Retry-After': String(SERVER_WINDOW_MS / 1000) } }
    )

const codeOf = (error: unknown) => (error instanceof Error && 'code' in error ? error.code : null)

// A fault of the server. The code is used by then and nothing gives it back, so the visitor asks for a new one. The log
// has no address
function signInFailed(step: 'users.ensure' | 'sessions.start', error: unknown) {
    log.error('drive.share', 'sign_in_failed', { step, code: codeOf(error), error: String(error) })
    return failed(
        503,
        'sign_in_failed',
        'The sign-in did not work. Ask for a new code and try again.'
    )
}

// A code is for one link. A purpose takes no capitals, and the id of a link is a ULID, which does not tell them apart
const purposeOf = (link: CheckedShareLink) => `share:${link.id.toLowerCase()}`

const roleToGive = (link: CheckedShareLink): ShareRole | null =>
    link.role === 'commentor' || link.role === 'editor' ? link.role : null

// In lower case and with no spaces, so that one address is one key of the limit and one user
const email = z.string().trim().toLowerCase().pipe(z.email())
const codeArgs = z.object({ email })
// Ferrobase refuses a name with a control or a format character, and it does so after the code is used. So the route
// refuses such a name first
const NAME = /^[^\p{Cc}\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]*$/u
const verifyArgs = z.object({
    id: z.string().min(1),
    code: z.string(),
    // The name of a new user. A user who is there keeps the own name
    name: z.string().trim().max(200).regex(NAME).optional(),
})

/** False when the link of `link` sends no code: a demo user sends no mail. */
export async function sendsCodes(db: ReadDb, link: CheckedShareLink) {
    const row = await db.get('drive/share_links', link.id, { fields: ['owner'] as const })
    return Boolean(row?.owner) && !(await isDemoUser(db, row?.owner ?? ''))
}

/** The name of the item of the link, or null when a code must not go out. */
async function mailedItem(db: Db, link: CheckedShareLink) {
    if (!(await sendsCodes(db, link))) return null
    const item = await db.get('drive/items', link.target, { fields: ['name'] as const })
    return item?.name ?? null
}

async function sendCode(link: CheckedShareLink, address: string, item: string) {
    try {
        const { id } = await codes.issue({
            purpose: purposeOf(link),
            subject: address,
            ttl: CODE_MS,
            proof: 'email',
            mail: codeMail(item),
        })
        return Response.json({ id })
    } catch (error) {
        if (codeOf(error) === 'rate_limited') return tooMany()
        // The rules of Ferrobase for an address are stricter than those of zod, such as a label of at most 63 bytes
        if (codeOf(error) === 'invalid_email') return badRequest()
        throw error
    }
}

// The answer does not depend on who has the address: the mail goes to each one
routes.post(
    '/share/code',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            if (roleToGive(link) === null) return noSignIn()
            const { data } = codeArgs.safeParse(await bodyOf(request))
            if (!data) return badRequest()
            const item = await mailedItem(db, link)
            if (item === null) return noSignIn()
            const isAllowed = await allowRequest({ db, kv }, SHARE_LIMITS.code, data.email)
            if (!isAllowed) return tooManyRequests(SHARE_LIMITS.code.windowMs)
            return sendCode(link, data.email, item)
        }),
    { public: true }
)

/** The email that the code proves, or the answer of a code that proves none. */
async function redeemed(link: CheckedShareLink, id: string, code: string) {
    try {
        return await codes.redeem({ id, code, purpose: purposeOf(link) })
    } catch (error) {
        if (codeOf(error) === 'invalid_code') return invalidCode()
        // The wrong codes of one address of a network
        if (codeOf(error) === 'rate_limited') return tooMany()
        throw error
    }
}

async function shareOf(tx: Tx, item: string, user: string) {
    const [share] = await tx.find('drive/shares', {
        where: { item: { _eq: item }, user: { _eq: user } },
        fields: ['role'] as const,
        limit: 1,
    })
    return share
}

// The message of the role change is for the owner of the folder
const tooManyShared = () =>
    failed(
        409,
        'too_many_shared_items',
        'This file has too many attached files to give you more rights. Tell the person who sent the link.'
    )

const reasonOf = (error: unknown) =>
    error instanceof Error && 'reason' in error ? error.reason : null

/**
 * Gives a weaker share of the user the role of the link. A stronger one stays. `isShared` is false when the item has no
 * share of the user. A share of very many attached files cannot get another role: that is the answer of a refusal.
 */
async function raiseShare(db: Db, item: string, user: string, role: ShareRole) {
    try {
        const isShared = await db.transaction(async tx => {
            const share = await shareOf(tx, item, user)
            if (share && strongestRole([share.role, role]) !== share.role) {
                await tx.update('drive/shares', share.id, { role })
            }
            return Boolean(share)
        })
        return { isShared }
    } catch (error) {
        if (reasonOf(error) === 'too_many_shared_items') return tooManyShared()
        throw error
    }
}

/** A new share has no bound. `created_by` is the guest: the link gave the right, and nobody gets a notice. */
async function createShare(db: Db, item: string, user: string, role: ShareRole) {
    await db.transaction(async tx => {
        // Another sign-in of the same guest can have made it by now
        if (!(await shareOf(tx, item, user))) {
            await tx.create('drive/shares', { item, user, role, created_by: user })
        }
        return null
    })
}

/** The new session, or the answer of a refusal. */
async function startSession(ctx: RouteContext<true>, userId: string) {
    try {
        return await ctx.auth.sessions.start(userId, { reason: 'A code of a share link' })
    } catch (error) {
        const code = codeOf(error)
        // A second factor: a code by mail must not go around it. With `requireMfa`, the account that `ensure` made
        // stays: server code cannot read that setting, so it cannot refuse first (G234 of Ferrobase)
        if (code === 'mfa_enrolled' || code === 'mfa_required') return fullSignIn()
        if (code === 'rate_limited') return tooMany()
        if (code === 'server_error') return signInFailed('sessions.start', error)
        throw error
    }
}

/** The user of the address, a new guest when there is none, or the answer of a refusal. */
async function userOf(ctx: RouteContext<true>, proven: { address: string; name?: string }) {
    try {
        const { user } = await ctx.auth.users.ensure({
            email: proven.address,
            role: 'guest',
            ...(proven.name && { name: proven.name }),
        })
        return user
    } catch (error) {
        const code = codeOf(error)
        if (code === 'rate_limited') return tooMany()
        // A seat rule of a package of the server can refuse a guest
        if (code === 'seat_refused') return noSeat()
        // The server keeps the address for a sign-in that has no user
        if (code === 'conflict') return addressInUse()
        // A seat rule that fails gives this code too, and not `seat_check_failed` (G235 of Ferrobase)
        if (code === 'server_error') return signInFailed('users.ensure', error)
        throw error
    }
}

/**
 * The guest of a proven address, with the share of the link. A new share comes after the start of the session, so that a
 * start that is refused leaves no share. A share that fails there is a throw: the route then answers 500, and Ferrobase
 * ends the session. A refusal below 500 keeps a session, so each one comes before the start: also the role of a share
 * that is there, which the server can refuse. A start that fails after it leaves that role, which the link gives.
 * An owner, admin or member gets no share and no session here, because a code must not go around a password.
 */
async function signInGuest(
    ctx: RouteContext<true>,
    link: CheckedShareLink,
    proven: { address: string; name?: string }
) {
    const { db } = ctx.admin
    const role = roleToGive(link)
    if (role === null) return noSignIn()
    const user = await userOf(ctx, proven)
    if (user instanceof Response) return user
    if (user.role !== 'guest') return fullSignIn()
    const account = await db.get('users', user.id, { fields: ['disabled'] as const })
    if (account?.disabled !== false) return invalidCode()
    const item = await db.get('drive/items', link.target, { fields: ['owner'] as const })
    if (item === null) return notFound()
    // The owner of the item, from a time as a member, gets the session and no share: nobody has a share of an own item
    const isOwn = item.owner === user.id
    const raised = isOwn ? { isShared: true } : await raiseShare(db, link.target, user.id, role)
    if (raised instanceof Response) return raised
    const session = await startSession(ctx, user.id)
    if (session instanceof Response) return session
    if (!raised.isShared) await createShare(db, link.target, user.id, role)
    return Response.json(session)
}

routes.post(
    '/share/verify',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            if (roleToGive(link) === null) return noSignIn()
            const { data, error } = verifyArgs.safeParse(await bodyOf(request))
            if (error?.issues.some(issue => issue.path[0] === 'name')) return badName()
            if (!data) return invalidCode()
            const proven = await redeemed(link, data.id, data.code)
            if (proven instanceof Response) return proven
            return signInGuest(ctx, link, { address: proven, name: data.name })
        }),
    { public: true }
)
