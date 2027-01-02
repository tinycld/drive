// The list of a folder of a link, and the small pictures of its images. A visitor gets no owner, no other person and no
// folder above the link
import { files, type ReadDb, routes, type Tx, tokens } from 'ferrobase:server'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import {
    checkShareFile,
    MOST_SHARE_FILES,
    signShareFiles,
} from '@tinycld/core/server/sharing/file-ticket'
import type { CheckedShareLink } from '@tinycld/core/server/sharing/link'
import { answerTicketRequest } from '@tinycld/core/server/sharing/request'
import { COPY_MARK } from '@tinycld/drive/shared/copy-mark'
import { findFileIn, findLinkIn, isInLink, type ShareDb } from './find'
import { notFound, SCOPE, serverOf, withSession } from './session'

const PAGE = 500

// A ticket of a small picture is of its own scope, so that `/share/file` does not take it: that route gives the bytes of
// a file, which count
const THUMB_SCOPE = `${SCOPE}-thumb`
// `thumbs` of the field `file`
const THUMB_SIZES = ['96x96', '400x0']
const PICTURES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

interface Child {
    id: string
    name: string
    is_folder: number
    mime_type: string | null
    size: number
    updated: number | null
    has_file: number
}

interface After {
    /** 0 for a folder, 1 for a file: the folders come first, as in the list of drive */
    isFile: number
    name: string
    id: string
}

// Raw SQL: it only reads, for a route that checked the folder. One statement: a filter of `db.find` cannot continue
// after a name and an id. The index finds the items of the folder, and the statement then puts its folders first
const childrenOf = (db: Pick<Tx, 'sql'>, folder: string, after: After) =>
    db.sql<Child>`SELECT id, name, is_folder, mime_type, size, updated, COALESCE(file, '') != '' AS has_file
        FROM drive_items INDEXED BY "ix_drive_items:parent,name"
        WHERE parent = ${folder} AND (is_folder = 0, name, id) > (${after.isFile}, ${after.name}, ${after.id})
            AND COALESCE(attached_to, '') = ''
            AND (trashed_at IS NULL OR (trashed_at != ${COPY_MARK} AND COALESCE(trashed_root, '') != ''))
        ORDER BY is_folder = 0, name, id
        LIMIT ${PAGE + 1}`

// Raw SQL: it only reads the folders between the one of the link and a folder that `isInLink` checked, in one statement.
// The walk stops at the folder of the link, so no name above it goes out
const pathTo = (db: Pick<Tx, 'sql'>, target: string, folder: string) =>
    db.sql<{ id: string; name: string }>`WITH RECURSIVE up(id, name, parent, depth) AS (
            SELECT id, name, parent, 0 FROM drive_items WHERE id = ${folder}
            UNION ALL
            SELECT item.id, item.name, item.parent, up.depth + 1 FROM drive_items AS item
                JOIN up ON item.id = up.parent WHERE up.id != ${target}
        )
        SELECT id, name FROM up ORDER BY depth DESC`

/** The address of the small picture of each image, for the first `MOST_SHARE_FILES` of a page. */
async function thumbsOf(db: ShareDb, link: CheckedShareLink, rows: Child[]) {
    const images = rows.filter(row => !row.is_folder && PICTURES.has(row.mime_type ?? ''))
    const records = images.slice(0, MOST_SHARE_FILES).map(row => row.id)
    const what = { records, use: 'view' as const }
    const signed = await signShareFiles({ tokens }, THUMB_SCOPE, link, what, findFileIn(db))
    return new Map(
        signed.flatMap(file =>
            file ? [[file.record, `/api/${SCOPE}/share/thumb?fileToken=${file.fileToken}`]] : []
        )
    )
}

async function folderOf(db: ReadDb & ShareDb, target: string, id: string) {
    if (!(await isInLink(db, target, id))) return null
    const item = await db.get('drive/items', id, { fields: ['name', 'is_folder'] as const })
    return item?.is_folder ? { id, name: item.name } : null
}

// `?folder=` is the folder of the link when it is absent. `?name=`, `?after=` and `?kind=file` are `next` of the page
// before
routes.get(
    '/share/children',
    (request, ctx) =>
        withSession(request, ctx, async link => {
            const { db } = ctx.admin
            const query = new URL(request.url).searchParams
            const folder = await folderOf(db, link.target, query.get('folder') ?? link.target)
            if (folder === null) return notFound()
            const after = {
                isFile: query.get('kind') === 'file' ? 1 : 0,
                name: query.get('name') ?? '',
                id: query.get('after') ?? '',
            }
            const found = await childrenOf(db, folder.id, after)
            const rows = found.slice(0, PAGE)
            const thumbs = await thumbsOf(db, link, rows)
            const items = rows.map(row => ({
                id: row.id,
                name: row.name,
                isFolder: Boolean(row.is_folder),
                mimeType: row.mime_type ?? '',
                size: row.size,
                updated: row.updated ?? undefined,
                thumbUrl: thumbs.get(row.id),
                ...(!row.is_folder && !row.has_file && { hasNoContent: true }),
            }))
            const last = rows.at(-1)
            const next =
                found.length > PAGE && last
                    ? { name: last.name, id: last.id, isFolder: Boolean(last.is_folder) }
                    : null
            const path = await pathTo(db, link.target, folder.id)
            // The folder left the link after the check: the walk then ends above it
            if (path[0]?.id !== link.target) return notFound()
            return Response.json({ folder, path, items, next })
        }),
    { public: true }
)

/** The answer of a small picture. The headers are those of a shared file. */
async function thumbResponse(fileId: string, size: string) {
    const opened = await files.get(fileId, { thumb: size }).catch((error: unknown) => {
        const code = error instanceof Error && 'code' in error ? error.code : null
        // A file that is no picture, or one that went away
        if (code === 'not_found' || code === 'thumb_unsupported') return null
        throw error
    })
    if (opened === null) return notFound()
    return new Response(opened.body, {
        headers: {
            'Content-Type': opened.file.type,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': 'sandbox',
            'Referrer-Policy': 'no-referrer',
            'Cross-Origin-Resource-Policy': 'same-origin',
        },
    })
}

// The limit is `SHARE_LIMITS.ticket`: one page can show hundreds of pictures
routes.get(
    '/share/thumb',
    (request, ctx) => {
        const { db } = ctx.admin
        const check = () =>
            checkShareFile({ tokens }, THUMB_SCOPE, request, findLinkIn(db), findFileIn(db))
        return answerTicketRequest(serverOf(ctx), SHARE_LIMITS.ticket, check, ({ file }) => {
            const asked = new URL(request.url).searchParams.get('size') ?? ''
            const size = THUMB_SIZES.includes(asked) ? asked : String(THUMB_SIZES[0])
            return thumbResponse(file.id, size)
        })
    },
    { public: true }
)
