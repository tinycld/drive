// `POST /api/drive/export { item, to }`: the document as a PDF or an SVG of its first page, in a stored file of no
// record. The answer has its signed address
import { convert, files, jobs, log, type RouteContext, routes } from 'ferrobase:server'
import { tooManyRequests } from '@tinycld/core/server/rate-limit'
import { z } from 'zod'
import { exportFormat, isBusy, isUnreadable, readToConvert } from './documents'

const DROP = 'drive.drop-export'
const DAY = 86_400_000
const ADDRESS_MINUTES = 10
const EXPORTS_AT_MOST = 20
const EXPORTS_WINDOW_MS = 10 * 60 * 1000
// An SVG of a sheet or of a long text is some hundred times its input. This holds the SVG of the sample sheet (9 MB)
// and a PDF with all pictures of an input of 5 MiB. It is also the most that one export keeps on the disk for a day
const OUTPUT_BYTES_AT_MOST = 32 * 1024 * 1024

const exportArgs = z.object({ item: z.string().min(1), to: z.enum(['pdf', 'svg']) })

const failed = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status })

const noExport = () => failed(422, 'unsupported_format', 'This file cannot be exported.')

const tooLarge = () => failed(422, 'too_large', 'This file is too large to export.')

const baseName = (name: string) => {
    const dot = name.lastIndexOf('.')
    return dot > 0 ? name.slice(0, dot) : name
}

async function askedFor(request: Request) {
    try {
        return exportArgs.safeParse(await request.json()).data ?? null
    } catch {
        return null
    }
}

async function stored(
    bytes: Uint8Array<ArrayBuffer>,
    options: { from: string; to: string; name: string }
) {
    const { from, to, name } = options
    const { file } = await convert.file(bytes, { from, to, store: { name } })
    if (file.size > OUTPUT_BYTES_AT_MOST) {
        await files.delete(file.id)
        return tooLarge()
    }
    await jobs.enqueue(DROP, { file: file.id }, { delay: DAY })
    const signed = await files.url(file.id, { minutes: ADDRESS_MINUTES })
    // The server writes its public address, and a client can reach it at another one: the answer is the path, as that
    // of a zip, and the client puts its own address before it
    return Response.json({ file: file.id, url: signed.slice(signed.indexOf('/api/files/')) })
}

async function exportItem(request: Request, ctx: RouteContext) {
    const asked = await askedFor(request)
    if (!asked) return failed(400, 'invalid_request', 'Send an item and a format.')
    // `ctx.db` reads with the rules of the caller: it gives no item that the caller may not read, and none to a user with
    // the level `none` in drive
    const item = await ctx.db.get('drive/items', asked.item, {
        fields: ['name', 'mime_type', 'file'] as const,
    })
    if (!item) return failed(404, 'not_found', 'This file does not exist.')
    const from = exportFormat(item.name, item.mime_type ?? '')
    if (!item.file || !from || from === asked.to) return noExport()

    const hit = await ctx.limit({
        key: `drive.export:${ctx.user.id}`,
        max: EXPORTS_AT_MOST,
        windowMs: EXPORTS_WINDOW_MS,
    })
    if (!hit.allowed) return tooManyRequests(hit.retryAfterMs)

    const bytes = await readToConvert(item.file)
    if (bytes === null) return tooLarge()
    try {
        const name = `${baseName(item.name)}.${asked.to}`
        return await stored(bytes, { from, to: asked.to, name })
    } catch (error) {
        if (isBusy(error)) return failed(503, 'server_busy', 'The server is busy. Try again.')
        // Above the limit of the files of the server
        if (error instanceof Error && 'code' in error && error.code === 'too_large')
            return tooLarge()
        if (!isUnreadable(error)) throw error
        log.warn('drive.export', 'a file could not be exported', { item: asked.item })
        return failed(422, 'export_failed', 'This file could not be exported.')
    }
}

routes.post('/export', exportItem)

const dropArgs = z.object({ file: z.string().min(1) })

jobs.define<z.infer<typeof dropArgs>>(DROP, async ({ payload }) => {
    const { file } = dropArgs.parse(payload)
    try {
        await files.delete(file)
    } catch (error) {
        // Gone, or a record holds it now: it is not the file of an export then
        const code = error instanceof Error && 'code' in error ? error.code : null
        if (code !== 'not_found' && code !== 'conflict') throw error
    }
})
