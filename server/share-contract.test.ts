// The public links of files: the contract of core, who makes and changes a link, and what a visitor gets
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import {
    proveShareContract,
    type ShareUnderTest,
} from '@tinycld/core/server/sharing/share-contract'
import {
    insert,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const LINKS = 'drive/share_links'

const refused = (reason: string) => ({ code: 'rejected', reason })

const temporary = mkdtempSync(join(tmpdir(), 'drive-share-'))
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    // Each visitor of these tests has an address of its own, so that the limits of one network do not add up
    const proxy = { 'http.trustedProxy': '127.0.0.1/32' }
    server = await startCoreServer('test', proxy).finally(() => vi.unstubAllEnvs())
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
    rmSync(temporary, { recursive: true, force: true })
})

/** For a state that no screen makes, such as a link that ended. No rule and no hook runs. */
function database<T>(run: (db: DatabaseSync) => T): T {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return run(db)
    } finally {
        db.close()
    }
}

const member = () => clients.signIn('member')

async function upload(user: SignedInClient, text: string): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
        body: text,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

async function make(owner: SignedInClient, name: string, values: Row = {}) {
    const row = { id: newId(), name, is_folder: false, owner: owner.id, ...values }
    return insert(owner, ITEMS, row)
}
const folder = (owner: SignedInClient, name: string, values: Row = {}) =>
    make(owner, name, { is_folder: true, ...values })
const textFile = async (owner: SignedInClient, name: string, values: Row = {}) =>
    make(owner, name, { file: await upload(owner, name), size: name.length, ...values })

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'viewer', ...values })

const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>

const makeLink = async (user: SignedInClient, item: { id: string }, more: Row = {}) => {
    const answer = await call(user, 'drive.makeLink', { item: item.id, role: 'viewer', ...more })
    return answer as unknown as { link: string; token: string }
}
const changeLink = (user: SignedInClient, link: string, change: Row) =>
    call(user, 'drive.changeLink', { link, ...change })

const linkRow = async (user: SignedInClient, id: string) =>
    (await rows(user, LINKS)).find(row => row.id === id)

let visitors = 0
/** The requests of one visitor, with no account. */
function visitor() {
    visitors += 1
    const address = `10.${Math.floor(visitors / 250)}.${visitors % 250}.1`
    return (path: string, init: RequestInit = {}) =>
        fetch(`${server.url}${path}`, {
            ...init,
            headers: { 'X-Forwarded-For': address, ...init.headers },
        })
}

const SHARE = '/api/drive/share'

async function open(token: string) {
    const get = visitor()
    const answer = await get(`${SHARE}/open`, { method: 'POST', body: JSON.stringify({ token }) })
    const body = (await answer.json()) as Row
    const headers = { 'X-Share-Token': String(body.sessionToken ?? '') }
    return {
        status: answer.status,
        body,
        get,
        document: () => get(`${SHARE}/document`, { headers }),
        download: () => get(`${SHARE}/download`, { method: 'POST', headers }),
        addresses: (records: string[]) =>
            get(`${SHARE}/addresses`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ records }),
            }),
    }
}

const REFUSED = [401, 404, 410]

type Session = Awaited<ReturnType<typeof open>>

async function addressOf(session: Session, record: string): Promise<string | null> {
    // A link that is closed gives no session
    if (REFUSED.includes(session.status)) return null
    const answer = await session.addresses([record])
    if (REFUSED.includes(answer.status)) return null
    expect(answer.status, await answer.clone().text()).toBe(200)
    const [address] = (await answer.json()) as (string | null)[]
    return address ?? null
}

async function adminChange(user: SignedInClient, change: Row) {
    const answer = await manager.fetch(`/api/auth/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(change),
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
}

interface Shared {
    owner: SignedInClient
    link: string
    token: string
    record: string
}

const ONE_FILE = 'A link of one file opens that file, wherever it is. The folder links move files.'

/**
 * A share for the contract of core. `trashed` is the item that goes to the trash: the record, or what holds it.
 * `suspend` is what an admin does to the owner of the link.
 */
async function underTest(
    { owner, link, token, record }: Shared,
    { trashed = record, suspend = { disabled: true } as Row } = {}
): Promise<ShareUnderTest> {
    const session = await open(token)
    expect(session.status).toBe(200)
    return {
        record,
        addressOf: id => addressOf(session, id),
        open: address => session.get(address),
        changes: {
            moveOut: ONE_FILE,
            trash: () => update(owner, ITEMS, trashed, { trashed_at: Date.now() }),
            replaceFile: async () =>
                call(owner, 'drive.replaceFile', {
                    item: record,
                    file: await upload(owner, 'new'),
                }),
            close: () => changeLink(owner, link, { isActive: false }),
            end: async () =>
                database(db =>
                    db.prepare('UPDATE drive_share_links SET expires_at = 1 WHERE id = ?').run(link)
                ),
            remove: async () =>
                database(db => db.prepare('DELETE FROM drive_share_links WHERE id = ?').run(link)),
            suspendOwner: () => adminChange(owner, suspend),
        },
    }
}

async function fileLink(owner?: SignedInClient): Promise<Shared> {
    const user = owner ?? (await member())
    const file = await textFile(user, `${newId()}.txt`)
    return { owner: user, record: file.id, ...(await makeLink(user, file)) }
}

describe('the contract of a link', () => {
    test('a link of a file opens only that file, and only while it is good', async () => {
        await proveShareContract(async () => underTest(await fileLink()))
    })

    test('a link of a document opens its images, not after the document is in the trash', async () => {
        await proveShareContract(async () => {
            const owner = await member()
            const document = await textFile(owner, 'doc.txt')
            const image = await textFile(owner, 'image.txt', { attached_to: document.id })
            const link = await makeLink(owner, document)
            return underTest({ owner, record: image.id, ...link }, { trashed: document.id })
        })
    })

    test('an image in the trash is not in the link of its document', async () => {
        await proveShareContract(async () => {
            const owner = await member()
            const document = await textFile(owner, 'doc.txt')
            const image = await textFile(owner, 'image.txt', { attached_to: document.id })
            return underTest({ owner, record: image.id, ...(await makeLink(owner, document)) })
        })
    })

    test('after an offboard to a member, the link is a link of the new owner', async () => {
        await proveShareContract(async () => {
            const made = await fileLink()
            const heir = await member()
            await removeUser(made.owner, heir)
            return underTest({ ...made, owner: heir }, { suspend: { role: 'guest' } })
        })
    })

    test('after an offboard to a guest, the link is closed for good', async () => {
        const made = await fileLink()
        const session = await open(made.token)
        const address = await addressOf(session, made.record)
        const guest = await clients.signIn('guest')
        await removeUser(made.owner, guest)

        expect((await open(made.token)).status).toBe(410)
        expect((await session.document()).status).toBe(410)
        expect(await addressOf(session, made.record)).toBe(null)
        expect((await session.get(String(address))).status).toBe(410)
        await adminChange(guest, { role: 'member' })
        expect((await open(made.token)).status).toBe(410)
    })
})

async function removeUser(leaver: SignedInClient, heir: SignedInClient) {
    const answer = await manager.fetch(`/api/auth/admin/users/${leaver.id}?transferTo=${heir.id}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
    await server.jobs.idle()
}

describe('the owner of a link', () => {
    test('only the owner of the item makes and changes a link', async () => {
        const [alice, bob, stranger] = [await member(), await member(), await member()]
        const guest = await clients.signIn('guest')
        const team = await folder(alice, 'Team')
        const file = await textFile(alice, 'plan.txt', { parent: team.id })
        await share(alice, team, { user: bob.id, role: 'editor' })
        await share(alice, team, { user: guest.id, role: 'editor' })
        await server.jobs.idle()
        // A file of another person in the folder of the owner: the owner of the tree makes no link on it
        const ofBob = await textFile(bob, 'bob.txt', { parent: team.id })
        await server.jobs.idle()
        const noItem = refused('no_such_item')
        // A guest has no right to write in the package at all
        const noAccess = refused('package_no_access')
        await expect(makeLink(guest, file)).rejects.toMatchObject(noAccess)
        for (const user of [bob, stranger]) {
            await expect(makeLink(user, file)).rejects.toMatchObject(noItem)
        }
        await expect(makeLink(alice, ofBob)).rejects.toMatchObject(noItem)
        await expect(makeLink(alice, { id: newId() })).rejects.toMatchObject(noItem)

        const { link, token } = await makeLink(alice, file)
        const noLink = refused('no_such_link')
        const ofGuest = changeLink(guest, link, { role: 'viewer' })
        await expect(ofGuest).rejects.toMatchObject(noAccess)
        const closeOfGuest = changeLink(guest, link, { isActive: false })
        await expect(closeOfGuest).rejects.toMatchObject(noLink)
        for (const user of [bob, stranger]) {
            await expect(changeLink(user, link, { isActive: false })).rejects.toMatchObject(noLink)
        }
        for (const user of [bob, stranger, guest]) {
            expect((await rows(user, LINKS)).filter(row => row.item === file.id)).toEqual([])
        }
        await expect(changeLink(alice, newId(), { isActive: false })).rejects.toMatchObject(noLink)
        const ofOwn = await makeLink(bob, ofBob)
        await expect(changeLink(alice, ofOwn.link, { isActive: false })).rejects.toMatchObject(
            noLink
        )
        expect((await rows(alice, LINKS)).map(row => row.token)).toEqual([token])
    })

    test('a closed link does not open again, and it takes no other change', async () => {
        const alice = await member()
        const { link, token } = await fileLink(alice)
        await changeLink(alice, link, { isActive: false })
        expect((await open(token)).status).toBe(410)
        const closed = refused('link_closed')
        const changes: Row[] = [{ isActive: true }, { role: 'editor' }, { expiresAt: null }]
        for (const change of changes) {
            await expect(changeLink(alice, link, change)).rejects.toMatchObject(closed)
        }
        await changeLink(alice, link, { isActive: false })
        expect((await linkRow(alice, link))?.is_active).toBe(false)
    })

    test('the next request gets the new role, and the new end', async () => {
        const alice = await member()
        const { link, token } = await fileLink(alice)
        await changeLink(alice, link, { role: 'editor' })
        const asEditor = await open(token)
        expect(asEditor.body.role).toBe('editor')
        await changeLink(alice, link, { role: 'viewer' })
        // The session of the old role ends
        expect((await asEditor.document()).status).toBe(401)
        expect((await open(token)).body.role).toBe('viewer')

        const expiresAt = Date.now() + 60_000
        await changeLink(alice, link, { expiresAt })
        const document = (await (await (await open(token)).document()).json()) as Row
        expect(document.expiresAt).toBe(expiresAt)
        await changeLink(alice, link, { expiresAt: null })
        expect((await linkRow(alice, link))?.expires_at).toBe(null)
        const past = changeLink(alice, link, { expiresAt: Date.now() - 1 })
        await expect(past).rejects.toMatchObject(refused('bad_expiry'))
    })

    test('a link of a folder is always a viewer link, also from an invite', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const { link } = await makeLink(alice, team, { role: 'editor' })
        expect((await linkRow(alice, link))?.role).toBe('viewer')
        const wider = changeLink(alice, link, { role: 'commentor' })
        await expect(wider).rejects.toMatchObject(refused('folder_link_viewer'))

        const emails = [`${newId().toLowerCase()}@example.test`]
        await call(alice, 'drive.invite', { item: team.id, emails, role: 'editor' })
        const roles = (await rows(alice, LINKS)).filter(row => row.item === team.id)
        expect(roles.map(row => row.role)).toEqual(['viewer', 'viewer'])
    })

    test('no link for an item in the trash', async () => {
        const alice = await member()
        const file = await textFile(alice, 'gone.txt')
        await update(alice, ITEMS, file.id, { trashed_at: Date.now() })
        await expect(makeLink(alice, file)).rejects.toMatchObject(refused('item_in_trash'))
    })

    test('the log of changes has no token of a link', async () => {
        const alice = await member()
        const { link, token } = await fileLink(alice)
        await changeLink(alice, link, { isActive: false })
        const entries = (await rows(manager, 'core/audit_logs')).filter(
            row => row.resource_id === link
        )
        expect(entries.map(row => row.verb).sort()).toEqual(['created', 'updated'])
        expect(JSON.stringify(entries)).not.toContain(token)
    })
})

describe('a visitor', () => {
    test('gets the name and the file, and a download counts one time', async () => {
        const alice = await member()
        const file = await textFile(alice, 'plan.txt')
        const { link, token } = await makeLink(alice, file)
        const session = await open(token)
        expect(session.body).toMatchObject({
            name: 'plan.txt',
            mimeType: 'text/plain',
            isFolder: false,
            target: file.id,
            role: 'viewer',
        })
        expect((await linkRow(alice, link))?.last_used_at).toEqual(expect.any(Number))

        const document = (await (await session.document()).json()) as Row
        expect(document).toMatchObject({
            name: 'plan.txt',
            mimeType: 'text/plain',
            size: 'plan.txt'.length,
            expiresAt: null,
            fileUrl: expect.stringMatching(/^\/api\/drive\/share\/file\?fileToken=/),
        })
        const shown = await session.get(String(document.fileUrl))
        expect(await shown.text()).toBe('plan.txt')
        expect(shown.headers.get('content-disposition')).toMatch(/^attachment|^inline/)
        expect((await linkRow(alice, link))?.downloads).toBe(0)

        const { fileUrl } = (await (await session.download()).json()) as { fileUrl: string }
        const head = await session.get(fileUrl, { method: 'HEAD' })
        expect(head.status).toBe(200)
        for (const _read of [1, 2]) {
            const answer = await session.get(fileUrl)
            expect(answer.headers.get('content-disposition')).toContain('attachment')
            expect(await answer.text()).toBe('plan.txt')
        }
        const row = await linkRow(alice, link)
        expect([row?.downloads, row?.day_downloads]).toEqual([1, 1])
        expect(row?.download_day).toBe(new Date().toISOString().slice(0, 10))
    })

    test('learns nothing of an item that is in the trash, not complete or not there', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const file = await textFile(alice, 'plan.txt', { parent: team.id })
        const { token } = await makeLink(alice, file)
        const answerOf = async (of: string) => {
            const { status, body } = await open(of)
            return { status, body }
        }
        const unknown = await answerOf('a'.repeat(64))
        expect(unknown.status).toBe(404)

        // The folder above is in the trash
        await update(alice, ITEMS, team.id, { trashed_at: Date.now() })
        expect(await answerOf(token)).toEqual(unknown)
        await update(alice, ITEMS, team.id, { trashed_at: null })
        expect((await open(token)).status).toBe(200)

        // A WebDAV copy that runs has the mark 1
        database(db =>
            db.prepare('UPDATE drive_items SET trashed_at = 1 WHERE id = ?').run(file.id)
        )
        expect(await answerOf(token)).toEqual(unknown)
    })

    test('gets a folder with no file', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        expect(session.body).toMatchObject({ name: 'Team', isFolder: true })
        const document = (await (await session.document()).json()) as Row
        expect(document).toMatchObject({ name: 'Team', isFolder: true })
        expect(document.fileUrl).toBeUndefined()
        expect((await session.download()).status).toBe(404)
    })

    test('a link of an invite opens the same way', async () => {
        const alice = await member()
        const file = await textFile(alice, 'plan.txt')
        const emails = [`${newId().toLowerCase()}@example.test`]
        await call(alice, 'drive.invite', { item: file.id, emails, role: 'commentor' })
        const [link] = (await rows(alice, LINKS)).filter(row => row.item === file.id)
        const session = await open(String(link?.token))
        expect(session.body).toMatchObject({ name: 'plan.txt', role: 'commentor' })
    })

    test('the route visitor gives member, guest and visitor', async () => {
        const [alice, bob, stranger] = [await member(), await member(), await member()]
        const guest = await clients.signIn('guest')
        const file = await textFile(alice, 'plan.txt')
        await share(alice, file, { user: bob.id, role: 'editor' })
        await share(alice, file, { user: guest.id })
        const { token } = await makeLink(alice, file)
        const ask = (user: SignedInClient, of = token) =>
            user.fetch(`${SHARE}/visitor`, { method: 'POST', body: JSON.stringify({ token: of }) })
        const answerOf = async (user: SignedInClient) => (await ask(user)).json()

        expect(await answerOf(alice)).toEqual({ kind: 'member', role: 'owner' })
        expect(await answerOf(bob)).toEqual({ kind: 'member', role: 'editor' })
        // The level of a guest in a package is `none` until a row says more
        expect(await answerOf(guest)).toEqual({ kind: 'visitor', role: null })
        await packageLevel(guest, 'readonly')
        expect(await answerOf(guest)).toEqual({ kind: 'guest', role: 'viewer' })
        expect(await answerOf(stranger)).toEqual({ kind: 'visitor', role: null })
        expect((await ask(alice, 'a'.repeat(64))).status).toBe(404)
        const anonymous = await visitor()(`${SHARE}/visitor`, {
            method: 'POST',
            body: JSON.stringify({ token }),
        })
        expect([401, 403]).toContain(anonymous.status)
    })
})

const LINK_ANSWER = {
    error: { code: 'link_not_found', message: 'This link does not exist.' },
}

const packageLevel = (user: SignedInClient, access: string) =>
    insert(manager, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'drive', access })

describe('the owner closes a link', () => {
    for (const level of ['readonly', 'none']) {
        test(`with the level ${level}, but makes and changes none`, async () => {
            const alice = await member()
            const file = await textFile(alice, 'plan.txt')
            const { link, token } = await makeLink(alice, file)
            await packageLevel(alice, level)
            const noWrite = refused(level === 'none' ? 'package_no_access' : 'package_read_only')
            await expect(makeLink(alice, file)).rejects.toMatchObject(noWrite)
            await expect(changeLink(alice, link, { role: 'editor' })).rejects.toMatchObject(noWrite)
            const both = changeLink(alice, link, { isActive: false, expiresAt: null })
            await expect(both).rejects.toMatchObject(noWrite)
            await changeLink(alice, link, { isActive: false })
            expect((await open(token)).status).toBe(410)
        })
    }

    test('as a guest, and no other person does', async () => {
        const alice = await member()
        const { link, token, record } = await fileLink(alice)
        const guest = await clients.signIn('guest')
        const other = await clients.signIn('guest')
        // No screen gives a guest an item. The person who is a guest now made it as a member
        database(db => {
            db.prepare('UPDATE drive_items SET owner = ? WHERE id = ?').run(guest.id, record)
            db.prepare('UPDATE drive_share_links SET owner = ? WHERE id = ?').run(guest.id, link)
        })
        const noLink = refused('no_such_link')
        for (const user of [other, alice]) {
            await expect(changeLink(user, link, { isActive: false })).rejects.toMatchObject(noLink)
        }
        await expect(changeLink(guest, link, { role: 'editor' })).rejects.toMatchObject(
            refused('package_no_access')
        )
        await changeLink(guest, link, { isActive: false })
        await adminChange(guest, { role: 'member' })
        expect((await open(token)).status).toBe(410)
    })
})

describe('a signed-in visitor and the package level', () => {
    const ask = async (user: SignedInClient, token: string) =>
        (
            await user.fetch(`${SHARE}/visitor`, {
                method: 'POST',
                body: JSON.stringify({ token }),
            })
        ).json()

    test('with the level none, the own role counts as none', async () => {
        const [alice, bob, carol] = [await member(), await member(), await member()]
        const file = await textFile(alice, 'plan.txt')
        await share(alice, file, { user: bob.id, role: 'editor' })
        await share(alice, file, { user: carol.id, role: 'editor' })
        await share(alice, file, { user: manager.id })
        const { token } = await makeLink(alice, file)
        await packageLevel(bob, 'none')
        await packageLevel(carol, 'readonly')
        await packageLevel(manager, 'none')

        expect(await ask(bob, token)).toEqual({ kind: 'visitor', role: null })
        expect(await ask(carol, token)).toEqual({ kind: 'member', role: 'editor' })
        // An owner of the organization always passes
        expect(await ask(manager, token)).toEqual({ kind: 'member', role: 'viewer' })
    })
})

describe('the count of a link', () => {
    test('a new address to view counts nothing', async () => {
        const alice = await member()
        const document = await textFile(alice, 'doc.txt')
        const image = await textFile(alice, 'image.txt', { attached_to: document.id })
        const { link, token } = await makeLink(alice, document)
        const session = await open(token)
        await session.addresses([document.id, image.id])
        expect((await linkRow(alice, link))?.downloads).toBe(0)
    })

    test('the size is that of the item, with no opening of the file', async () => {
        const alice = await member()
        const file = await textFile(alice, 'plan.txt')
        const { token } = await makeLink(alice, file)
        await server.jobs.idle()
        database(db => db.prepare('UPDATE drive_items SET size = 999 WHERE id = ?').run(file.id))
        const shown = (await (await (await open(token)).document()).json()) as Row
        expect(shown.size).toBe(999)
    })

    test('the last use is written at most one time in a minute', async () => {
        const alice = await member()
        const { link, token } = await fileLink(alice)
        const used = async () => (await linkRow(alice, link))?.last_used_at as number
        const set = (time: number) =>
            database(db =>
                db
                    .prepare('UPDATE drive_share_links SET last_used_at = ? WHERE id = ?')
                    .run(time, link)
            )
        const recent = Date.now() - 30_000
        set(recent)
        await open(token)
        expect(await used()).toBe(recent)
        const old = Date.now() - 61_000
        set(old)
        await open(token)
        expect(await used()).toBeGreaterThan(old)
    })
})

/** `levels` folders, each in the one before. Gives the id of the deepest one. */
function chain(owner: SignedInClient, levels: number): string {
    const ids = Array.from({ length: levels }, () => newId())
    database(db => {
        const add = db.prepare(
            `INSERT INTO drive_items (id, name, is_folder, owner, parent, size) VALUES (?, 'd', 1, ?, ?, 0)`
        )
        for (const [index, id] of ids.entries()) {
            add.run(id, owner.id, index === 0 ? null : String(ids[index - 1]))
        }
    })
    return String(ids.at(-1))
}

describe('what a visitor is told', () => {
    test('a route with nothing to give answers as a token with no link', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const { token } = await makeLink(alice, team)
        const answer = await (await open(token)).download()
        expect(answer.status).toBe(404)
        expect(await answer.json()).toEqual(LINK_ANSWER)
    })

    test('a file in folders that are too deep is a link that does not exist', async () => {
        const alice = await member()
        const file = await textFile(alice, 'deep.txt')
        const { token } = await makeLink(alice, file)
        const session = await open(token)
        const address = await addressOf(session, file.id)
        const deepest = chain(alice, 260)
        database(db =>
            db.prepare('UPDATE drive_items SET parent = ? WHERE id = ?').run(deepest, file.id)
        )

        const again = await open(token)
        expect([again.status, again.body]).toEqual([404, LINK_ANSWER])
        expect((await session.document()).status).toBe(404)
        expect((await session.get(String(address))).status).toBe(404)
    })

    test('an end that the database cannot hold is a bad end', async () => {
        const alice = await member()
        const file = await textFile(alice, 'plan.txt')
        const latest = Date.UTC(9999, 11, 31, 23, 59, 59, 999)
        const bad = refused('bad_expiry')
        for (const expiresAt of [latest + 1, 1e16, 1e300]) {
            await expect(makeLink(alice, file, { expiresAt })).rejects.toMatchObject(bad)
        }
        const { link } = await makeLink(alice, file, { expiresAt: latest })
        const wider = changeLink(alice, link, { expiresAt: latest + 1 })
        await expect(wider).rejects.toMatchObject(bad)
    })

    test('after 60 openings in a minute, one network gets 429 for one link', async () => {
        const alice = await member()
        const { token } = await fileLink(alice)
        const get = visitor()
        const once = () => get(`${SHARE}/open`, { method: 'POST', body: JSON.stringify({ token }) })
        for (let opening = 0; opening < 60; opening += 1) expect((await once()).status).toBe(200)
        const refusal = await once()
        expect(refusal.status).toBe(429)
        expect(refusal.headers.get('retry-after')).toBe('60')
        expect(await refusal.json()).toMatchObject({ error: { code: 'too_many_requests' } })
    })

    test('a folder link gives nested files, also those of other people', async () => {
        const [alice, bob] = [await member(), await member()]
        const team = await folder(alice, 'Team')
        await share(alice, team, { user: bob.id, role: 'editor' })
        await server.jobs.idle()
        const sub = await folder(bob, 'Sub', { parent: team.id })
        const ofBob = await textFile(bob, 'bob.txt', { parent: sub.id })
        await server.jobs.idle()
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const address = await addressOf(session, ofBob.id)
        expect(await (await session.get(String(address))).text()).toBe('bob.txt')
    })

    test('a link is closed while its owner is disabled, and open again after that', async () => {
        const alice = await member()
        const { token } = await fileLink(alice)
        await adminChange(alice, { disabled: true })
        expect((await open(token)).status).toBe(410)
        await adminChange(alice, { disabled: false })
        expect((await open(token)).status).toBe(200)
    })

    for (const [name, type, content] of [
        ['page.html', 'text/html', '<!doctype html><script>alert(1)</script>'],
        [
            'image.svg',
            'image/svg+xml',
            '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ],
    ] as const) {
        test(`${name} is a download that a browser does not run`, async () => {
            const alice = await member()
            const stored = await alice.fetch('/api/files', {
                method: 'POST',
                headers: { 'content-type': type, 'x-file-name': name },
                body: content,
            })
            const { id: fileId } = (await stored.json()) as { id: string }
            const file = await make(alice, name, { file: fileId, size: content.length })
            const { token } = await makeLink(alice, file)
            const session = await open(token)
            const answer = await session.get(String(await addressOf(session, file.id)))
            // The server takes the type from the first bytes, and finds no SVG
            const found = type === 'image/svg+xml' ? 'text/xml' : type
            expect(answer.headers.get('content-type')).toBe(found)
            expect(answer.headers.get('content-disposition')).toMatch(/^attachment;/)
            expect(answer.headers.get('content-security-policy')).toBe('sandbox')
            expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
        })
    }
})
