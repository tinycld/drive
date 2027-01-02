// The files of a person who leaves. With a new owner, the items of the root are in one folder of that person
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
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
const ACCESS = 'drive/access'
const LINKS = 'drive/share_links'
const VERSIONS = 'drive/versions'

const temporary = mkdtempSync(join(tmpdir(), 'drive-offboard-'))
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    server = await startCoreServer().finally(() => vi.unstubAllEnvs())
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
    rmSync(temporary, { recursive: true, force: true })
})

/** For a test that needs more rows than it can make through the screens. No rule and no hook runs. */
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
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'editor', ...values })

const items = async (user: SignedInClient) => rows(user, ITEMS)
const names = async (user: SignedInClient) => (await items(user)).map(row => row.name).sort()

async function read(user: SignedInClient, item: { id: string }) {
    const row = (await items(user)).find(found => found.id === item.id)
    const answer = await user.fetch(`/api/files/${row?.file}`)
    expect(answer.status).toBe(200)
    return answer.text()
}

const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>

function askToRemove(leaver: SignedInClient, to?: SignedInClient) {
    const query = to ? `?transferTo=${to.id}` : ''
    return manager.fetch(`/api/auth/admin/users/${leaver.id}${query}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
}

async function remove(leaver: SignedInClient, to?: SignedInClient) {
    const answer = await askToRemove(leaver, to)
    const body = (await answer.json()) as Row
    expect({ status: answer.status, body }).toMatchObject({ status: 200 })
    await server.jobs.idle()
    return (body.packages as Record<string, Row>).drive
}

const nameOf = async (user: SignedInClient) =>
    String((await rows(manager, 'users')).find(row => row.id === user.id)?.name)

const invite = (owner: SignedInClient, item: { id: string }) =>
    call(owner, 'drive.invite', {
        item: item.id,
        emails: [`${newId().toLowerCase()}@example.test`],
        role: 'viewer',
    })

/** The counter of drive of one user. */
async function counted(user: SignedInClient) {
    const found = (await rows(manager, 'core/storage_usage')).find(
        row => row.entry === `drive:${user.id}`
    )
    return Number(found?.bytes ?? 0)
}

describe('a person who leaves with a new owner', () => {
    /**
     * The leaver has a shared folder with a file of another person, a file in the root, a file in a folder of a third
     * person, a link, and a share of the item of a third person.
     */
    async function tree() {
        const [leaver, heir, friend, third] = [
            await member(),
            await member(),
            await member(),
            await member(),
        ]
        const team = await folder(leaver, 'Team')
        await share(leaver, team, { user: friend.id })
        await share(leaver, team, { user: heir.id })
        const deep = await folder(leaver, 'Deep', { parent: team.id })
        const own = await textFile(leaver, 'own.txt', { parent: deep.id })
        const ofFriend = await textFile(friend, 'friend.txt', { parent: deep.id })
        const loose = await textFile(leaver, 'loose.txt')
        const theirs = await folder(third, 'Theirs')
        await share(third, theirs, { user: leaver.id })
        await server.jobs.idle()
        const inTheirs = await textFile(leaver, 'in-theirs.txt', { parent: theirs.id })
        await call(leaver, 'drive.snapshot', { item: own.id, label: 'First' })
        await invite(leaver, loose)
        await server.jobs.idle()
        return { leaver, heir, friend, third, team, deep, own, ofFriend, loose, theirs, inTheirs }
    }

    test('who pays, who owns and who can read after the hand-over', async () => {
        const t = await tree()
        database(db =>
            db.prepare('UPDATE users SET name = ? WHERE id = ?').run(`A/B ${newId()}`, t.leaver.id)
        )
        const name = (await nameOf(t.leaver)).replace('/', '_')
        const bytes = await counted(t.leaver)
        // The count of items in folders of other people goes into the audit entry of the delete
        expect(await remove(t.leaver, t.heir)).toEqual({
            filesMoved: 2,
            itemsInFoldersOfOthers: 1,
            linksClosed: 0,
        })

        // The files of a removed person are in one folder of the new owner
        const all = await items(t.heir)
        const box = all.find(row => row.name === `Files of ${name}`)
        expect(box).toMatchObject({ owner: t.heir.id, is_folder: true, parent: null })
        const parentOf = (item: { id: string }) => all.find(row => row.id === item.id)?.parent
        expect([parentOf(t.team), parentOf(t.loose)]).toEqual([box?.id, box?.id])
        // A file in the folder of another person stays there
        expect(parentOf(t.inTheirs)).toBe(t.theirs.id)
        expect(all.find(row => row.id === t.inTheirs.id)?.owner).toBe(t.heir.id)

        // The new owner reads each file of the tree at once
        for (const item of [t.own, t.ofFriend, t.loose, t.inTheirs]) await read(t.heir, item)
        // A person whose share stays reads what that person read before
        expect(await read(t.friend, t.own)).toBe('own.txt')
        expect(await read(t.friend, t.ofFriend)).toBe('friend.txt')
        expect((await names(t.friend)).includes('loose.txt')).toBe(false)
        expect(await read(t.third, t.inTheirs)).toBe('in-theirs.txt')

        // Who pays
        expect(await counted(t.leaver)).toBe(0)
        expect(await counted(t.heir)).toBe(bytes)
        const versions = (await rows(t.heir, VERSIONS)).filter(row => row.item === t.own.id)
        expect(versions.map(row => row.owner)).toEqual([t.heir.id])
    })

    test('the new owner reads, moves and deletes an item in the folder of a third person', async () => {
        const t = await tree()
        await remove(t.leaver, t.heir)
        expect(await read(t.heir, t.inTheirs)).toBe('in-theirs.txt')

        await update(t.heir, ITEMS, t.inTheirs.id, { parent: null })
        const moved = (await items(t.heir)).find(row => row.id === t.inTheirs.id)
        expect(moved?.parent).toBe(null)

        await update(t.heir, ITEMS, t.inTheirs.id, { trashed_at: Date.now() })
        await call(t.heir, 'drive.deleteForever', { item: t.inTheirs.id })
        await server.jobs.idle()
        expect((await items(t.heir)).map(row => row.id)).not.toContain(t.inTheirs.id)
        expect((await items(t.third)).map(row => row.id)).not.toContain(t.inTheirs.id)
    })

    test('the new owner has no row of rights for an item that is now an own one', async () => {
        const [leaver, heir] = [await member(), await member()]
        const mine = await folder(heir, 'Mine')
        await share(heir, mine, { user: leaver.id })
        await server.jobs.idle()
        const theirFile = await textFile(leaver, 'in-mine.txt', { parent: mine.id })
        await server.jobs.idle()
        const rowsOfHeir = () =>
            database(db =>
                db
                    .prepare('SELECT item FROM drive_access WHERE user = ? AND item = ?')
                    .all(heir.id, theirFile.id)
            )
        expect(rowsOfHeir()).toHaveLength(1)

        await remove(leaver, heir)

        expect(rowsOfHeir()).toEqual([])
        expect(await read(heir, theirFile)).toBe('in-mine.txt')
    })

    test('the removed person is in no share, and the links go to the new owner', async () => {
        const t = await tree()
        await remove(t.leaver, t.heir)
        const shares = database(db =>
            db.prepare('SELECT item, user FROM drive_shares').all()
        ) as Row[]
        expect(shares.filter(row => row.user === t.leaver.id)).toEqual([])
        // The new owner has no share of an own item
        expect(shares.filter(row => row.user === t.heir.id)).toEqual([])
        const access = database(db =>
            db.prepare('SELECT id FROM drive_access WHERE user = ?').all(t.leaver.id)
        )
        expect(access).toEqual([])
        const links = (await rows(t.heir, LINKS)).filter(row => row.item === t.loose.id)
        expect(links.map(({ owner, is_active }) => ({ owner, is_active }))).toEqual([
            { owner: t.heir.id, is_active: true },
        ])
        // The rows of the new owner are only for the items of other people
        const own = (await rows(t.heir, ACCESS)).filter(row => row.user === t.heir.id)
        expect(own.map(row => row.item)).toContain(t.ofFriend.id)
    })

    test('a share of the new owner stays when it gives more than the ownership', async () => {
        const [leaver, heir, friend, third] = [
            await member(),
            await member(),
            await member(),
            await member(),
        ]
        const theirs = await folder(third, 'Theirs')
        await share(third, theirs, { user: leaver.id })
        await share(third, theirs, { user: friend.id })
        await server.jobs.idle()
        // A folder of the leaver in the tree of another person, with a share for the new owner
        const mine = await folder(leaver, 'Mine', { parent: theirs.id })
        await share(leaver, mine, { user: heir.id })
        await server.jobs.idle()
        const other = await textFile(friend, 'other.txt', { parent: mine.id })

        await remove(leaver, heir)
        expect(await read(heir, other)).toBe('other.txt')
    })

    // Core refuses it, for each package
    test('a guest cannot be the new owner, and nothing changes', async () => {
        const leaver = await member()
        const guest = await clients.signIn('guest')
        const team = await folder(leaver, 'Team')
        const file = await textFile(leaver, 'plan.txt', { parent: team.id })
        await invite(leaver, file)
        await server.jobs.idle()

        const answer = await askToRemove(leaver, guest)
        expect({ status: answer.status, body: await answer.json() }).toMatchObject({
            status: 409,
            body: { error: { detail: { reason: 'offboard_guest_heir' } } },
        })
        const kept = database(db => ({
            items: db
                .prepare(
                    'SELECT name, parent, owner FROM drive_items WHERE owner = ? ORDER BY name'
                )
                .all(leaver.id),
            links: db
                .prepare('SELECT is_active, owner FROM drive_share_links WHERE item = ?')
                .all(file.id),
        }))
        expect(kept).toEqual({
            items: [
                { name: 'Team', parent: null, owner: leaver.id },
                { name: 'plan.txt', parent: team.id, owner: leaver.id },
            ],
            links: [{ is_active: 1, owner: leaver.id }],
        })
    })
})

describe('a person who leaves with no new owner', () => {
    test('the files stay, the links close and the shares of the person go', async () => {
        const [leaver, friend] = [await member(), await member()]
        const team = await folder(leaver, 'Team')
        await share(leaver, team, { user: friend.id })
        const file = await textFile(leaver, 'plan.txt', { parent: team.id })
        const theirs = await folder(friend, 'Theirs')
        await share(friend, theirs, { user: leaver.id })
        await invite(leaver, file)
        await server.jobs.idle()

        expect(await remove(leaver)).toEqual({ linksClosed: 1 })
        expect(await read(friend, file)).toBe('plan.txt')
        const left = database(db => ({
            shares: db.prepare('SELECT id FROM drive_shares WHERE user = ?').all(leaver.id),
            access: db.prepare('SELECT id FROM drive_access WHERE user = ?').all(leaver.id),
            links: db
                .prepare('SELECT is_active FROM drive_share_links WHERE item = ?')
                .all(file.id),
            parent: db.prepare('SELECT parent, owner FROM drive_items WHERE id = ?').get(team.id),
        }))
        expect(left).toEqual({
            shares: [],
            access: [],
            links: [{ is_active: 0 }],
            parent: { parent: null, owner: leaver.id },
        })
    })
})

test('a person with more than 10,000 items can leave', async () => {
    const [leaver, heir, friend] = [await member(), await member(), await member()]
    const shared = await folder(leaver, 'Shared')
    const grant = await share(leaver, shared, { user: friend.id })
    const theirs = await folder(friend, 'Theirs')
    const given = await share(friend, theirs, { user: leaver.id })
    await server.jobs.idle()
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            `INSERT INTO drive_items (id, name, is_folder, parent, owner, size)
             VALUES (?, ?, 0, ?, ?, 0)`
        )
        const right = db.prepare(
            `INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, ?, 1)`
        )
        // 12,000 items in the root, and 10,000 items of another person in a folder of the leaver
        for (let at = 0; at < 12_000; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, null, leaver.id)
        }
        for (let at = 0; at < 10_000; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, shared.id, friend.id)
            right.run(newId(), id, grant.id, friend.id, 'editor')
            right.run(newId(), id, null, leaver.id, 'owner')
        }
        // And 10,000 items that a share gives to the leaver
        for (let at = 0; at < 10_000; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, theirs.id, friend.id)
            right.run(newId(), id, given.id, leaver.id, 'editor')
        }
        db.exec('COMMIT')
    })

    const start = performance.now()
    expect(await remove(leaver, heir)).toMatchObject({ filesMoved: 12_001, linksClosed: 0 })
    process.stdout.write(`offboard of 22,000 items: ${Math.round(performance.now() - start)} ms\n`)
    const left = database(db => ({
        root: db
            .prepare('SELECT count(*) AS n FROM drive_items WHERE owner = ? AND parent IS NULL')
            .get(heir.id),
        ofLeaver: db
            .prepare('SELECT count(*) AS n FROM drive_access WHERE user = ?')
            .get(leaver.id),
        ofHeir: db.prepare('SELECT count(*) AS n FROM drive_access WHERE user = ?').get(heir.id),
    }))
    expect(left).toEqual({ root: { n: 1 }, ofLeaver: { n: 0 }, ofHeir: { n: 10_000 } })
}, 180_000)

test('a share on an attached file itself goes to the new owner, with its role', async () => {
    const [leaver, heir, friend] = [await member(), await member(), await member()]
    const document = await make(leaver, 'Text.txt')
    const image = await make(leaver, 'Image.png', { attached_to: document.id })
    const grant = await share(leaver, image, { user: friend.id })
    await server.jobs.idle()

    await remove(leaver, heir)
    const left = database(db =>
        db
            .prepare('SELECT share, user, role, can_write FROM drive_access WHERE item = ?')
            .all(image.id)
            .map(row => ({ ...row }))
    )
    expect(left).toEqual([{ share: grant.id, user: friend.id, role: 'editor', can_write: 1 }])
})
