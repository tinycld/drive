// The routes of a visitor with no account: the opening of a link, what the page shows, and the addresses of its files.
// The address of a file has a ticket of one file of one link. No signed address of `files.url` goes to a visitor, because
// nobody can end it before its time.
import { type Db, files, log, type ReadDb, routes, tokens } from 'ferrobase:server'
import { loadBranding } from '@tinycld/core/server/branding'
import {
    countDownload,
    type DownloadLimits,
    downloadLimitReached,
    SHARE_LIMITS,
} from '@tinycld/core/server/sharing/downloads'
import {
    MOST_SHARE_FILES,
    type ShareFileUse,
    signShareFiles,
} from '@tinycld/core/server/sharing/file-ticket'
import { type CheckedShareLink, resolveShareLink } from '@tinycld/core/server/sharing/link'
import { answerShareRequest } from '@tinycld/core/server/sharing/request'
import { openShareSession } from '@tinycld/core/server/sharing/session'
import { z } from 'zod'
import { findFileIn, findLinkIn, type ShareDb } from './find'
import { bodyOf, notFound, SCOPE, serverOf, withSession } from './session'

// The limits of the operator are for server code of core only, so a link of drive has none yet. 0 is no limit
const DOWNLOAD_LIMITS: DownloadLimits = { lifetime: 0, perDay: 0 }

const fileUrlOf = (fileToken: string) => `/api/${SCOPE}/share/file?fileToken=${fileToken}`

const ITEM_FIELDS = ['name', 'is_folder', 'mime_type', 'file', 'updated'] as const

const targetOf = (db: ReadDb, link: CheckedShareLink) =>
    db.get('drive/items', link.target, { fields: ITEM_FIELDS })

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
            await db.update('drive/share_links', link.id, { last_used_at: Date.now() })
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

async function sizeOf(fileId: string) {
    const { file, body } = await files.get(fileId)
    await body.cancel()
    return file.size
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
            const [address] = await addressesOf(db, link, [link.target], 'view')
            if (!address || !item.file) return notFound()
            return Response.json({
                ...shown,
                size: await sizeOf(item.file),
                fileUrl: address.url,
                fileUrlEndsAt: address.endsAt,
            })
        }),
    { public: true }
)

const addressArgs = z.object({ records: z.array(z.string()).max(MOST_SHARE_FILES) })

// New addresses for a page with many files, such as a document with images
routes.post(
    '/share/addresses',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { data } = addressArgs.safeParse(await bodyOf(request))
            if (!data) return new Response('Bad request', { status: 400 })
            const signed = await addressesOf(ctx.admin.db, link, data.records, 'view')
            return Response.json(signed.map(address => address?.url ?? null))
        }),
    { public: true }
)

/** Counts one download of the link. False when it has none left. The read and the write are in one transaction. */
const countOne = (db: Db, id: string) =>
    db.transaction(async tx => {
        const row = await tx.get('drive/share_links', id, {
            fields: ['downloads', 'day_downloads', 'download_day'] as const,
        })
        // The link went away after its check. This one request gets 429, and the next one gets 404
        if (row === null) return false
        const counters = {
            count: row.downloads,
            dayCount: row.day_downloads,
            day: row.download_day ?? '',
        }
        const next = countDownload(counters, DOWNLOAD_LIMITS, Date.now())
        if (next === null) return false
        await tx.update('drive/share_links', id, {
            downloads: next.count,
            day_downloads: next.dayCount,
            download_day: next.day,
        })
        return true
    })

// The visitor asked for the download, so it counts here, and not at the GET of the address
routes.post(
    '/share/download',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            const [address] = await addressesOf(db, link, [link.target], 'download')
            if (!address) return notFound()
            if (!(await countOne(db, link.id))) return downloadLimitReached()
            return Response.json({ fileUrl: address.url })
        }),
    { public: true }
)
