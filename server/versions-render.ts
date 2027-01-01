// The HTML of a version of a document, from the render and the compare of its kind (`document-kinds.ts`). A version is
// read with the rules of the caller: one that the caller cannot see has the answer of one that does not exist.
import { log, type RouteContext, routes } from 'ferrobase:server'
import { documentKindOf, type VersionSource } from './document-kinds'

// A route answer has no limit but the memory of the call (16 MiB), and a call over it cannot answer. The text is in that
// memory one time as a string of up to 2 bytes for each byte, and one time as bytes
const PREVIEW_BYTES_AT_MOST = 2 * 1024 ** 2

// The HTML is of the content of a user. A person can open the address itself, so the browser must run nothing of it
const HEADERS = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': 'sandbox',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
}

const FIELDS = ['item', 'number', 'file', 'state', 'mime_type'] as const

const failed = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status })

const notFound = () => failed(404, 'not_found', 'This preview does not exist.')

const askedFor = (request: Request, key: string) => new URL(request.url).searchParams.get(key)

const versionOf = async (ctx: RouteContext, id: string | null) =>
    id ? ctx.db.get('drive/versions', id, { fields: FIELDS }) : null

const sourceOf = ({ file, state }: { file: string; state?: string | null }): VersionSource => ({
    file,
    state: state ?? null,
})

type Fragment = { html: string } | { unsupported: string }

async function answerOf(step: string, version: string, work: () => Promise<Fragment>) {
    let fragment: Fragment
    try {
        fragment = await work()
    } catch (error) {
        log.warn('drive.documents', 'kind_failed', { step, version, error: String(error) })
        return failed(500, 'preview_failed', 'This preview could not be made.')
    }
    if ('unsupported' in fragment) return failed(422, 'compare_unsupported', fragment.unsupported)
    const html = new Blob([fragment.html])
    if (html.size > PREVIEW_BYTES_AT_MOST) {
        const message = 'This document is too large to show here. Download it to read it.'
        return failed(422, 'preview_too_large', message)
    }
    return new Response(html, { headers: HEADERS })
}

routes.get('/versions/render', async (request, ctx) => {
    const version = await versionOf(ctx, askedFor(request, 'version'))
    const kind = version ? documentKindOf(version.mime_type) : undefined
    if (!version?.file || !kind?.render) return notFound()
    const render = kind.render.bind(kind)
    const source = sourceOf({ file: version.file, state: version.state })
    return answerOf('render', version.id, async () => ({ html: await render(source) }))
})

/** The saved file of now. It is `current` in the address. */
async function currentContent(ctx: RouteContext, item: string) {
    const row = await ctx.db.get('drive/items', item, { fields: ['file', 'mime_type'] as const })
    return row?.file ? { source: sourceOf({ file: row.file }), type: row.mime_type } : null
}

async function versionBefore(ctx: RouteContext, item: string, number: number) {
    const [row] = await ctx.db.find('drive/versions', {
        where: { item: { _eq: item }, number: { _lt: number } },
        fields: FIELDS,
        orderBy: [{ field: 'number', direction: 'desc' }],
        limit: 1,
    })
    return row
}

type Version = NonNullable<Awaited<ReturnType<typeof versionOf>>>

const sourceOfVersion = (version: Version) =>
    version.file ? sourceOf({ file: version.file, state: version.state }) : null

/**
 * The two contents of a compare, the older one first, and the type of the content that is not of `version`. Null when one
 * of them does not exist for the caller.
 */
async function comparedSources(ctx: RouteContext, version: Version, wanted: string | null) {
    const own = sourceOfVersion(version)
    if (!own) return null
    if (wanted === 'current') {
        const now = await currentContent(ctx, version.item)
        return now && { older: own, newer: now.source, otherType: now.type }
    }
    if (!wanted) {
        const before = await versionBefore(ctx, version.item, version.number)
        const older = before ? sourceOfVersion(before) : null
        return { older, newer: own, otherType: before ? before.mime_type : version.mime_type }
    }
    const other = await versionOf(ctx, wanted)
    if (!other || other.item !== version.item) return null
    const source = sourceOfVersion(other)
    if (!source) return null
    const otherType = other.mime_type
    return other.number < version.number
        ? { older: source, newer: own, otherType }
        : { older: own, newer: source, otherType }
}

routes.get('/versions/compare', async (request, ctx) => {
    const version = await versionOf(ctx, askedFor(request, 'version'))
    const kind = version ? documentKindOf(version.mime_type) : undefined
    if (!version || !kind?.compare) return notFound()
    const compare = kind.compare.bind(kind)
    const sources = await comparedSources(ctx, version, askedFor(request, 'with'))
    if (!sources) return notFound()
    const { older, newer, otherType } = sources
    // A kind reads only its own types
    const isOfOneKind = documentKindOf(otherType) === kind
    return answerOf('compare', version.id, async () =>
        isOfOneKind
            ? compare(older, newer)
            : { unsupported: 'The file type changed, so these two cannot be compared.' }
    )
})
