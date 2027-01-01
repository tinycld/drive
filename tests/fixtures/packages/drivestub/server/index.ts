import { files, hooks, reject, rpc } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { roleOn } from '@tinycld/drive/server/access'
import { provideDocumentKind, type VersionSource } from '@tinycld/drive/server/document-kinds'
import { autoVersionsOn, keepVersion, type VersionInput } from '@tinycld/drive/server/versions'

// A kind of document of plain text
const TYPE = 'application/x-drivestub'

const textOf = async (file: string) => new Response((await files.get(file)).body).text()

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const escaped = (text: string) => text.replace(/[&<>]/g, character => ENTITIES[character] ?? '')

/** The texts that make the HTML fail or be large. */
async function htmlText({ file }: VersionSource) {
    const text = await textOf(file)
    if (text === 'boom') throw new Error('no fragment')
    return text === 'large' ? 'x'.repeat(3 * 1024 * 1024) : escaped(text)
}

provideDocumentKind('drivestub', {
    types: [TYPE],
    async blank(name) {
        if (name === 'broken') throw new Error('no blank')
        return new Blob([`# ${name}`]).bytes()
    },
    async render(source) {
        const state = source.state ? `<i>${escaped(await textOf(source.state))}</i>` : ''
        return `<p>${await htmlText(source)}</p>${state}`
    },
    async compare(older, newer) {
        const after = await htmlText(newer)
        if (after === 'binary') return { unsupported: 'This document has no compare.' }
        const before = older ? await htmlText(older) : ''
        return { html: `<del>${before}</del><ins>${after}</ins>` }
    },
})

rpc.define('drivestub.keep', (input: VersionInput, ctx) =>
    keepVersion({ db: ctx.admin.db, files }, { ...input, by: ctx.user.id })
)

rpc.define('drivestub.autoOn', (item: string, ctx) => autoVersionsOn(ctx.admin.db, item))

guardPackageWrites({ hooks, reject }, 'drivestub', ['drivestub/comments'])

rpc.define('drivestub.role', (item: string, ctx) =>
    // Full authority, as a job of a peer has. `roleOn` reads only rows of this user
    roleOn(ctx.admin.db, ctx.user, item)
)

// A move as server code makes it for the caller
rpc.define('drivestub.move', async (ask: { item: string; parent: string }, ctx) => {
    await ctx.admin.db.as(ctx.user).update('drive/items', ask.item, { parent: ask.parent })
    return null
})

// The role of another user, as a job reads it. A disabled user can call nothing
rpc.define('drivestub.roleOfUser', (ask: { user: string; item: string }, ctx) =>
    roleOn(ctx.admin.db, { id: ask.user }, ask.item)
)
