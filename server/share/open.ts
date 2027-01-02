// The routes of a visitor with no account: the opening of a link, what the page shows, and the addresses of its files.
// The address of a file has a ticket of one file of one link. No signed address of `files.url` goes to a visitor, because
// nobody can end it before its time.
import { type Db, files, log, type ReadDb, routes, tokens } from 'ferrobase:server'
import { loadBranding } from '@tinycld/core/server/branding'
import { downloadLimitReached, SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import {
    MOST_SHARE_FILES,
    type ShareFileUse,
    signShareFiles,
} from '@tinycld/core/server/sharing/file-ticket'
import { type CheckedShareLink, resolveShareLink } from '@tinycld/core/server/sharing/link'
import { answerShareRequest } from '@tinycld/core/server/sharing/request'
import { openShareSession } from '@tinycld/core/server/sharing/session'
import { z } from 'zod'
import { tooManyStreams } from '../stream-lease'
import { countLinkDownload } from './count'
import { hasNoPlace } from './file'
import { findFileIn, findLinkIn, type ShareDb } from './find'
import { sendsCodes } from './guest'
import { bodyOf, notFound, SCOPE, serverOf, withSession } from './session'

const LAST_USE_MS = 60_000

const fileUrlOf = (fileToken: string) => `/api/${SCOPE}/share/file?fileToken=${fileToken}`

const ITEM_FIELDS = ['name', 'is_folder', 'mime_type', 'file', 'size', 'updated'] as const

const targetOf = (db: ReadDb, link: CheckedShareLink) =>
    db.get('drive/items', link.target, { fields: ITEM_FIELDS })

/** A write for each opening would be a write and an entry of the log for each reload of a page. */
async function noteUse(db: Db, id: string) {
    const row = await db.get('drive/share_links', id, { fields: ['last_used_at'] as const })
    const now = Date.now()
    if (row === null || now - (row.last_used_at ?? 0) < LAST_USE_MS) return
    await db.update('drive/share_links', id, { last_used_at: now })
}

const openArgs = z.object({ token: z.string(), visitorId: z.string().optional() })

// POST, because the token of the link must not be in a URL. The limit is `SHARE_LIMITS.link`: a token is a guess until
// the check, and 120 guesses a minute for one network are nothing against its 64 characters
routes.post(
    '/share/open',
    (request, ctx) => {
        const { db } = ctx.admin
        const check = async () => {
            const { data } = openArgs.safeParse(await bodyOf(request))
            const link = await resolveShareLink(data?.token ?? '', findLinkIn(db))
            return { link, visitorId: data?.visitorId }
        }
        return answerShareRequest(serverOf(ctx), SHARE_LIMITS.link, check, async opened => {
            const { link, visitorId } = opened
            const item = await targetOf(db, link)
            if (item === null) return notFound()
            await noteUse(db, link.id)
            const session = await openShareSession({ tokens }, SCOPE, link, visitorId)
            const shown = { name: item.name, mimeType: item.mime_type ?? '' }
            return Response.json({ ...session, ...shown, isFolder: item.is_folder })
        })
    },
    { public: true }
)

/** The address of the file of a record, or null when the link does not open it. */
async function addressesOf(
    db: ShareDb,
    link: CheckedShareLink,
    records: string[],
    use: ShareFileUse
) {
    const what = { records, use }
    const signed = await signShareFiles({ tokens }, SCOPE, link, what, findFileIn(db))
    return signed.map(file => file && { url: fileUrlOf(file.fileToken), endsAt: file.endsAt })
}

// What the page shows. A folder has no file: its content is a list of its own
routes.get(
    '/share/document',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            const item = await targetOf(db, link)
            if (item === null) return notFound()
            const { name: orgName } = await loadBranding({ db, files, log })
            const shown = {
                name: item.name,
                mimeType: item.mime_type ?? '',
                isFolder: item.is_folder,
                updated: item.updated ?? undefined,
                expiresAt: link.expiresAt,
                orgName: orgName || undefined,
            }
            if (item.is_folder) return Response.json(shown)
            // A file with no content yet: the link is good, so the page names the file and has no address to give
            if (!item.file) return Response.json({ ...shown, hasNoContent: true })
            const [address] = await addressesOf(db, link, [link.target], 'view')
            if (!address) return notFound()
            // The viewer of the page only sees a GET that failed, so the answer says why it would
            const isBusy = await hasNoPlace(link, ctx.client, item.size ?? 0)
            const hasNoCode = !(await sendsCodes(db, link))
            return Response.json({
                ...shown,
                ...(isBusy && { isBusy }),
                ...(hasNoCode && { hasNoCode }),
                size: item.size,
                fileUrl: address.url,
                fileUrlEndsAt: address.endsAt,
            })
        }),
    { public: true }
)

const addressArgs = z.object({
    records: z.array(z.string()).max(MOST_SHARE_FILES),
    // The first address of a preview, of one record
    isPreview: z.boolean().optional(),
})

/** True when the GET of the file of `record` would be refused for its place now. */
async function isBusyRecord(
    db: ShareDb,
    link: CheckedShareLink,
    client: Parameters<typeof hasNoPlace>[1],
    record: string
) {
    const item = await db.get('drive/items', record, { fields: ['size'] as const })
    return hasNoPlace(link, client, item?.size ?? 0)
}

// New addresses for a page with many files, such as a document with images
routes.post(
    '/share/addresses',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { data } = addressArgs.safeParse(await bodyOf(request))
            if (!data) return new Response('Bad request', { status: 400 })
            const { db } = ctx.admin
            const signed = await addressesOf(db, link, data.records, 'view')
            const [record] = data.records
            // A record with no address is not in the link, so its size must not be read
            const isAsked = data.isPreview && record && signed[0]
            if (isAsked && (await isBusyRecord(db, link, ctx.client, record))) {
                return tooManyStreams()
            }
            return Response.json(signed.map(address => address?.url ?? null))
        }),
    { public: true }
)

// A folder link names the file. With no body, it is the file of the link
const downloadArgs = z.object({ record: z.string().min(1) })

// The visitor asked for the download, so it counts here, and not at the GET of the address
routes.post(
    '/share/download',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            const record = downloadArgs.safeParse(await bodyOf(request)).data?.record ?? link.target
            const [address] = await addressesOf(db, link, [record], 'download')
            if (!address) return notFound()
            // Before the count: the browser would get the refusal of the GET as a download that failed, with no text
            if (await isBusyRecord(db, link, ctx.client, record)) return tooManyStreams()
            const counted = await countLinkDownload(db, link.id)
            if (counted === 'gone') return notFound()
            if (counted === 'used_up') return downloadLimitReached()
            return Response.json({ fileUrl: address.url })
        }),
    { public: true }
)
