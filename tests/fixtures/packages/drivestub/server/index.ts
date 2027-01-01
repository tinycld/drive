import { files, hooks, jobs, reject, rpc } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { roleOn } from '@tinycld/drive/server/access'
import { provideDocumentKind, type VersionSource } from '@tinycld/drive/server/document-kinds'
import { thinAll, thinDb } from '@tinycld/drive/server/thin'
import { versionCalls } from '@tinycld/drive/server/version-calls'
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
    async text({ file }) {
        const text = await textOf(file)
        if (text === 'boom') throw new Error('no words')
        // As a conversion that does not end: only the time limit of the call ends the run
        if (text === 'hang') await new Promise<never>(() => undefined)
        return `from the kind: ${text}`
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

rpc.define('drivestub.keep', (input: VersionInput & { copyBytesAtMost?: number }, ctx) => {
    const { copyBytesAtMost, ...version } = input
    const server = { db: ctx.admin.db, files, copyBytesAtMost }
    return keepVersion(server, { ...version, by: ctx.user.id })
})

// A seat rule of another package, which can refuse the new guest of a share link. Core's own rule counts no guest
hooks.beforeSeat(({ user }) => {
    if (user.email?.startsWith('no-place-')) {
        throw reject('stub_no_place', 'This text is for the people of the organization.')
    }
    if (user.email?.startsWith('broken-check-')) throw new Error('the stub cannot check the seat')
})

interface Call {
    call: 'replaceFile' | 'snapshot' | 'restoreVersion'
    input: { item: string; file: string; version: string }
    copyBytesAtMost?: number
    /** What happens after a copy: at the first copy, or with `always` at each one. */
    during?: { write?: string; always?: boolean; endShare?: string }
}

// A function of drive as `drive.*` runs it, with the limit and the events that a test chooses
rpc.define('drivestub.call', async (ask: Call, ctx) => {
    const { db } = ctx.admin
    let puts = 0
    async function afterCopy() {
        puts += 1
        const during = ask.during
        if (!during || (puts > 1 && !during.always)) return
        if (during.write !== undefined) {
            const stored = await files.put(during.write, { name: 'between.txt', type: TYPE })
            await db.update('drive/items', ask.input.item, { file: stored.id })
        }
        if (during.endShare) await db.delete('drive/shares', during.endShare)
    }
    const watched: typeof files = {
        ...files,
        get: (id, options) => files.get(id, options),
        delete: id => files.delete(id),
        async put(body, options) {
            const stored = await files.put(body, options)
            await afterCopy()
            return stored
        },
    }
    const server = { db, files: watched, reject, copyBytesAtMost: ask.copyBytesAtMost }
    await versionCalls(server)[ask.call](ctx.user, ask.input)
    return { puts }
})

interface Thin {
    report: string
    after: string
    now: number
    stop?: boolean
    failFirst?: boolean
    /** A version that gets a label between the choice and the removal. */
    label?: string
}

jobs.define<Thin>('drivestub.thin', async ({ payload, db }) => {
    const real = thinDb(db)
    const failed: string[] = []
    let transactions = 0
    const next = await thinAll(
        {
            ...real,
            async transaction(run, key) {
                transactions += 1
                if (payload.failFirst && transactions === 1) throw new Error('no storage')
                if (payload.label) {
                    await db.update('drive/versions', payload.label, { label: 'Keep' })
                }
                return real.transaction(run, key)
            },
        },
        payload.after,
        payload.now,
        () => payload.stop === true,
        item => failed.push(item)
    )
    // The answer of the run, for the test
    await db.update('drive/items', payload.report, {
        description: JSON.stringify({ next, failed }),
    })
})

rpc.define('drivestub.thin', async (ask: Thin) => {
    await jobs.enqueue('drivestub.thin', ask)
    return null
})

rpc.define('drivestub.autoOn', (item: string, ctx) => autoVersionsOn(ctx.admin.db, item))

guardPackageWrites({ hooks, reject }, 'drivestub', ['drivestub/comments'])

rpc.define('drivestub.role', (item: string, ctx) =>
    // Full authority, as a job of a peer has. `roleOn` reads only rows of this user
    roleOn(ctx.admin.db, ctx.user, item)
)

// The job that reads files, as a write of an item asks for it
rpc.define('drivestub.read', async (ids: string[]) => {
    await jobs.enqueue('drive.read-file', { ids }, { package: 'drive' })
    return null
})

rpc.define('drivestub.isStored', async (id: string) => {
    try {
        await (await files.get(id)).body.cancel()
        return true
    } catch {
        return false
    }
})

// A change and a delete of a share link as server code makes them for the caller: no client writes a link
rpc.define('drivestub.link', async (ask: { id: string; change: 'update' | 'delete' }, ctx) => {
    const { db } = ctx.admin
    if (ask.change === 'update') {
        await db.update('drive/share_links', ask.id, { is_active: false })
    } else await db.delete('drive/share_links', ask.id)
    return null
})

// A move as server code makes it for the caller
rpc.define('drivestub.move', async (ask: { item: string; parent: string }, ctx) => {
    await ctx.admin.db.as(ctx.user).update('drive/items', ask.item, { parent: ask.parent })
    return null
})

// The role of another user, as a job reads it. A disabled user can call nothing
rpc.define('drivestub.roleOfUser', (ask: { user: string; item: string }, ctx) =>
    roleOn(ctx.admin.db, { id: ask.user }, ask.item)
)
