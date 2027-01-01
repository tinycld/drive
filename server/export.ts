// `POST /api/drive/export { item, to }`: the document as a PDF or an SVG of its first page, in a stored file of no
// record. The answer has its signed address
import { convert, files, jobs, log, type RouteContext, routes } from 'ferrobase:server'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { z } from 'zod'
import { exportFormat, isBusy, isUnreadable, readToConvert } from './documents'

const DROP = 'drive.drop-export'
const DAY = 86_400_000
const ADDRESS_MINUTES = 10

const exportArgs = z.object({ item: z.string().min(1), to: z.enum(['pdf', 'svg']) })

const failed = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status })

const noExport = () => failed(422, 'unsupported_format', 'This file cannot be exported.')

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
    await jobs.enqueue(DROP, { file: file.id }, { delay: DAY })
    return Response.json({
        file: file.id,
        url: await files.url(file.id, { minutes: ADDRESS_MINUTES }),
    })
}

async function exportItem(request: Request, ctx: RouteContext) {
    const asked = await askedFor(request)
    if (!asked) return failed(400, 'invalid_request', 'Send an item and a format.')
    // `ctx.db` reads with the rules of the caller: it gives no item that the caller may not read
    const item = await ctx.db.get('drive/items', asked.item, {
        fields: ['name', 'mime_type', 'file'] as const,
    })
    const level = await packageAccessOf(ctx.admin.db, ctx.user, 'drive')
    if (!item || level === 'none') return failed(404, 'not_found', 'This file does not exist.')
    const from = exportFormat(item.name, item.mime_type ?? '')
    if (!item.file || !from || from === asked.to) return noExport()

    const bytes = await readToConvert(item.file)
    if (bytes === null) return failed(422, 'too_large', 'This file is too large to export.')
    try {
        const name = `${baseName(item.name)}.${asked.to}`
        return await stored(bytes, { from, to: asked.to, name })
    } catch (error) {
        if (isBusy(error)) return failed(503, 'server_busy', 'The server is busy. Try again.')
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
