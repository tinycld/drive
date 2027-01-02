// The download of a folder as a zip. A POST checks the request and gives an address that is good one time for 60 s. The
// GET of that address makes the zip from the tree of that time, and sends it while it reads the files: no file is whole
// in the memory. The files are stored with no compression, until G159 of Ferrobase gives a zip of the server
import { files, kv, log, type RouteContext, routes, tokens } from 'ferrobase:server'
import { allowRequest, tooManyRequests } from '@tinycld/core/server/rate-limit'
import { downloadLimitReached, SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import { newShareToken } from '@tinycld/core/server/sharing/link'
import { shareRefusal } from '@tinycld/core/server/sharing/refusal'
import { checkShareSession, shareTokenOf } from '@tinycld/core/server/sharing/session'
import { ZIP_BYTES_AT_MOST } from '@tinycld/drive/shared/limits'
import { ERRORS_FILE, safeSegment, type ZipEntry } from '@tinycld/drive/shared/zip-plan'
import { ZipPassThrough, Zip as ZipWriter } from 'fflate'
import { z } from 'zod'
import { countLinkDownload } from './share/count'
import { findLinkIn, isInLink, type ShareDb } from './share/find'
import { bodyOf, notFound, SCOPE, withSession } from './share/session'
import {
    hasPlace,
    type Lease,
    leasedStream,
    linkPlaces,
    type Places,
    takeLease,
    tooManyStreams,
    userPlaces,
} from './stream-lease'
import { type Zip, zipOfFolder, zipOfUser } from './zip-tree'

const ADDRESS_MS = 60_000
const TOKEN = /^[A-Za-z0-9]{64}$/

// Who asked for the zip. The GET checks it again
type Asked = { session: string; folder: string } | { user: string; item: string }

const keyOf = (token: string) => `zip:${token}`

const failed = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status })

const noAddress = () =>
    failed(404, 'zip_not_found', 'This download address is not valid. Start the download again.')

const tooLarge = (message: string) => failed(400, 'zip_too_large', message)

async function addressFor(asked: Asked) {
    const token = newShareToken()
    await kv.set(keyOf(token), asked, { ttl: ADDRESS_MS })
    return Response.json({ url: `/api/${SCOPE}/zip?token=${token}` })
}

const userArgs = z.object({ item: z.string().min(1) })

routes.post('/zip', async (request, ctx) => {
    const { data } = userArgs.safeParse(await bodyOf(request))
    if (!data) return failed(400, 'invalid_request', 'Send an item.')
    const zip = await zipOfUser(ctx.admin.db, ctx.user.id, data.item)
    if (zip === null) return failed(404, 'not_found', 'This file does not exist.')
    if ('refusal' in zip) return tooLarge(zip.refusal)
    return addressFor({ user: ctx.user.id, item: data.item })
})

/** The folder of a link, or one below it. Null when the link does not open it as a folder. */
async function linkedFolder(db: ShareDb, target: string, id: string) {
    if (!(await isInLink(db, target, id))) return null
    const item = await db.get('drive/items', id, { fields: ['name', 'is_folder'] as const })
    return item?.is_folder ? { id, name: item.name } : null
}

const linkArgs = z.object({ folder: z.string().min(1).optional() })

// The limits of a read of a link (`withSession`). A zip counts one download
routes.post(
    '/share/zip',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            const { data } = linkArgs.safeParse(await bodyOf(request))
            if (!data) return failed(400, 'invalid_request', 'Send a folder.')
            const folder = await linkedFolder(db, link.target, data.folder ?? link.target)
            if (folder === null) return notFound()
            const zip = await zipOfFolder(db, folder)
            if ('refusal' in zip) return tooLarge(zip.refusal)
            // As `/share/download`: the browser would show the refusal of the GET as a download that failed
            if (!(await hasPlace(linkPlaces(link.id, ctx.client)))) return tooManyStreams()
            const counted = await countLinkDownload(db, link.id)
            if (counted === 'gone') return notFound()
            if (counted === 'used_up') return downloadLimitReached()
            return addressFor({ session: shareTokenOf(request) ?? '', folder: folder.id })
        }),
    { public: true }
)

/** `places` counts the streams of the zip: those of the link, or of the user. */
const held = (zip: Zip, places: Places[]) => ('refusal' in zip ? zip : { ...zip, places })

/** The zip of the tree of now, or the answer when who asked for it can have it no more. */
async function zipNow({ admin, client }: RouteContext<true>, asked: Asked) {
    const { db } = admin
    if ('user' in asked) {
        const zip = await zipOfUser(db, asked.user, asked.item)
        return zip ? held(zip, userPlaces(asked.user)) : noAddress()
    }
    try {
        const find = findLinkIn(db)
        const { link } = await checkShareSession({ tokens }, SCOPE, asked.session, find)
        const folder = await linkedFolder(db, link.target, asked.folder)
        return folder
            ? held(await zipOfFolder(db, folder), linkPlaces(link.id, client))
            : notFound()
    } catch (error) {
        const refusal = shareRefusal(error)
        if (refusal === null) throw error
        return refusal
    }
}

// The dates that a zip can hold
const dateOf = (updated: number | null) => {
    const date = new Date(updated ?? Date.now())
    const year = date.getUTCFullYear()
    return year >= 1980 && year < 2100 ? date : new Date()
}

const NOTHING = new Uint8Array(0)

/** The bytes of the zip, in parts. One file is open at one time. */
async function* zipParts(entries: readonly ZipEntry[]) {
    const parts: Uint8Array[] = []
    const zip = new ZipWriter((error, part) => {
        if (error) throw error
        parts.push(part)
    })
    const start = (path: string, updated: number | null) => {
        const entry = new ZipPassThrough(path)
        entry.mtime = dateOf(updated)
        zip.add(entry)
        return entry
    }
    const errors: string[] = []
    let total = 0
    for (const { path, file, updated } of entries) {
        if (file === null) {
            start(path, updated).push(NOTHING, true)
            yield* parts.splice(0)
            continue
        }
        const opened = await files.get(file).catch((error: unknown) => {
            log.warn('drive.zip', 'file_not_opened', { file, error: String(error) })
            return null
        })
        if (opened === null) {
            errors.push(`${path}: the file did not open`)
            continue
        }
        const entry = start(path, updated)
        try {
            for await (const chunk of opened.body) {
                total += chunk.length
                // The size of an item can be smaller than its file, for a short time
                if (total > ZIP_BYTES_AT_MOST) break
                entry.push(chunk)
                yield* parts.splice(0)
            }
        } catch (error) {
            log.warn('drive.zip', 'file_not_read', { file, error: String(error) })
            errors.push(`${path}: the file is not complete`)
        }
        // A cut answer has no end, so the program that opens it says that the zip is not complete
        if (total > ZIP_BYTES_AT_MOST) throw new Error('the zip passed its limit of bytes')
        entry.push(NOTHING, true)
        yield* parts.splice(0)
    }
    if (errors.length > 0) {
        const text = `These files are not in the zip, or not complete:\n\n${errors.join('\n')}\n`
        const bytes = new Uint8Array(await new Blob([text]).arrayBuffer())
        start(ERRORS_FILE, null).push(bytes, true)
    }
    zip.end()
    yield* parts.splice(0)
}

/** RFC 6266. The name has no control character and no separator. */
function attachment(name: string) {
    const safe = `${safeSegment(name)}.zip`
    const ascii = safe.replace(/[^A-Za-z0-9 ._-]/gu, '_')
    const encoded = encodeURIComponent(safe).replace(
        /[!'()*]/g,
        character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    )
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

const zipResponse = (zip: Exclude<Zip, { refusal: string }>, lease: Lease) =>
    // A cancel closes the generator, and so the open file
    new Response(leasedStream(zipParts(zip.entries), lease), {
        headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': attachment(zip.name),
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cross-Origin-Resource-Policy': 'same-origin',
        },
    })

/** The zip, when `spend` takes the address. Each other way out, also a throw, frees the places of the lease. */
async function sentZip(
    zip: Parameters<typeof zipResponse>[0],
    lease: Lease,
    spend: () => Promise<boolean>
) {
    let answer: Response | null = null
    try {
        if (await spend()) answer = zipResponse(zip, lease)
    } finally {
        if (answer === null) await lease.release()
    }
    return answer ?? noAddress()
}

// A browser opens the address with no session, so the token is the access. The limit is that of the guesses of a network
// (`SHARE_LIMITS.link.network`). `stream`: a zip takes longer than the 10 s of a normal route
routes.get(
    '/zip',
    async (request, ctx) => {
        const { db } = ctx.admin
        const { network } = SHARE_LIMITS.link
        const isAllowed =
            ctx.client === null || (await allowRequest({ db, kv }, network, ctx.client.network))
        if (!isAllowed) return tooManyRequests(network.windowMs)
        const token = new URL(request.url).searchParams.get('token') ?? ''
        if (!TOKEN.test(token)) return noAddress()
        const asked = await kv.get<Asked>(keyOf(token))
        if (asked === null) return noAddress()
        // A HEAD must not use up the address
        if (request.method === 'HEAD') return new Response(null)
        const zip = await zipNow(ctx, asked)
        // Only one request deletes the entry, so only one gets the zip
        const spendAddress = () => kv.delete(keyOf(token))
        if (zip instanceof Response || 'refusal' in zip) {
            if (!(await spendAddress())) return noAddress()
            return zip instanceof Response ? zip : tooLarge(zip.refusal)
        }
        // The place comes before the use of the address, so that a refused request can try again with it
        const lease = await takeLease(db, zip.places)
        if (lease === null) return tooManyStreams()
        return sentZip(zip, lease, spendAddress)
    },
    { public: true, stream: true }
)
