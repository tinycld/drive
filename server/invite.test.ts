// The notification of a new share, and `drive.invite`: a share for a person with an account, and a link by mail for
// each other address
import { spawnSync } from 'node:child_process'
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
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
const LINKS = 'drive/share_links'

const refused = (reason: string) => ({ code: 'rejected', reason })

const root = resolve(import.meta.dirname, '../../..')
const binary = process.env.FERROBASE_BIN ?? resolve(root, '../ferrobase/ferrobase')
// The server keeps its data here, for the command that makes a demo user
const temporary = mkdtempSync(join(tmpdir(), 'drive-invite-'))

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

/** Only auth gives a user the mark of a demo user. */
function makeDemo(user: { id: string }) {
    const [data] = globSync('*/db/data.sqlite', { cwd: temporary })
    const directory = join(temporary, String(data), '../..')
    const command = ['auth', 'set-demo', '--user', user.id, '--package', 'drive']
    const done = spawnSync(binary, [...command, '--data', directory], {
        encoding: 'utf8',
        env: { ...process.env, FERROBASE_HTTP_PUBLIC_URL: server.url },
    })
    expect(done.stderr).toBe('')
}

const member = () => clients.signIn('member')

const userRow = async (user: { id: string }) => {
    const found = (await rows(manager, 'users')).find(row => row.id === user.id)
    if (!found) throw new Error('no user')
    return { name: String(found.name), email: String(found.email) }
}

async function make(owner: SignedInClient, values: Row = {}) {
    const row = { id: newId(), name: `File ${newId()}`, is_folder: false, owner: owner.id }
    return insert(owner, ITEMS, { ...row, ...values })
}

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'viewer', ...values })

const noticesOf = async (user: SignedInClient) =>
    (await rows(user, 'core/notifications')).filter(row => row.type === 'drive_file_shared')

const sharesOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, SHARES)).filter(row => row.item === item.id)

const linksOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, LINKS)).filter(row => row.item === item.id)

const invite = (user: SignedInClient, item: { id: string }, emails: string[], more: Row = {}) =>
    user.connection.call('drive.invite', {
        item: item.id,
        emails,
        role: 'viewer',
        ...more,
    }) as Promise<Row>

async function mailTo(address: string) {
    await server.jobs.idle()
    return server.mail({ to: address, kind: 'app' })
}

const address = () => `${newId().toLowerCase()}@example.test`

describe('the notification of a share', () => {
    test('a share gives the person one notification, and none to the giver', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await make(alice, { is_folder: true, name: 'Plans' })
        const file = await make(alice, { name: 'notes.txt' })
        const grant = await share(alice, folder, { user: bob.id })
        await share(alice, file, { user: bob.id })
        await server.jobs.idle()
        // A change of the role is no new share
        await update(alice, SHARES, grant.id, { role: 'editor' })
        await server.jobs.idle()

        const notices = await noticesOf(bob)
        expect(notices.map(({ title, path }) => ({ title, path })).sort(byTitle)).toEqual([
            {
                title: 'File shared with you: notes.txt',
                path: `/a/drive?file=${file.id}&preview=1`,
            },
            { title: 'File shared with you: Plans', path: `/a/drive/folder/${folder.id}` },
        ])
        expect(await noticesOf(alice)).toEqual([])
    })

    test('a share with a group gives no notification', async () => {
        const alice = await member()
        const bob = await member()
        const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
        await insert(manager, 'group_members', { id: newId(), group_id: group.id, user: bob.id })
        await share(alice, await make(alice), { group_id: group.id })
        await server.jobs.idle()
        expect(await noticesOf(bob)).toEqual([])
    })
})

const byTitle = (a: Row, b: Row) => String(a.title).localeCompare(String(b.title))

describe('an invite', () => {
    test('an invite gives a share to a member and a link by mail to another address', async () => {
        const alice = await member()
        const bob = await member()
        const item = await make(alice, { name: 'plan.txt' })
        const far = address()
        const emails = [(await userRow(bob)).email.toUpperCase(), far, far]

        const first = await invite(alice, item, emails, { role: 'editor', message: 'Look.' })
        expect(first).toEqual({ skipped: [] })
        // A second try makes no second share, and the answer names who has access already
        const again = [(await userRow(bob)).email, (await userRow(alice)).email]
        expect(await invite(alice, item, again)).toEqual({ skipped: again })

        expect((await sharesOf(alice, item)).map(({ user, role }) => ({ user, role }))).toEqual([
            { user: bob.id, role: 'editor' },
        ])
        const links = await linksOf(alice, item)
        expect(links.map(({ role, is_active }) => ({ role, is_active }))).toEqual([
            { role: 'editor', is_active: true },
        ])
        const mails = await mailTo(far)
        expect(mails).toHaveLength(1)
        expect(mails[0]?.text).toContain(`/p/drive/share/${links[0]?.token}`)
        expect(mails[0]?.text).toContain('Look.')
        expect(mails[0]?.subject).toBe(`${(await userRow(alice)).name} shared "plan.txt" with you`)
        expect(await mailTo((await userRow(bob)).email)).toEqual([])
        expect(await noticesOf(bob)).toHaveLength(1)
    })

    test('the mail has no HTML of the name', async () => {
        const alice = await member()
        const item = await make(alice, { name: '<img src=x>"&.txt' })
        const far = address()
        await invite(alice, item, [far], { message: '<script>alert(1)</script>' })
        const [mail] = await mailTo(far)
        expect(mail?.html).toContain('&lt;img src=x&gt;&quot;&amp;.txt')
        expect(mail?.html).toContain('&lt;script&gt;')
        expect(mail?.html).not.toContain('<img')
        expect(mail?.html).not.toContain('<script>')
    })

    test('a line break in a name does not go into the subject', async () => {
        const alice = await member()
        const item = await make(alice, { name: 'a\r\nBcc: x@example.test\u202E️.txt' })
        const far = address()
        await invite(alice, item, [far])
        const [mail] = await mailTo(far)
        expect(mail?.subject).toContain('a Bcc: x@example.test .txt')
        expect(mail?.subject).not.toMatch(/[\r\n]/)
    })

    test('only the owner of an item invites, and a stranger learns nothing', async () => {
        const alice = await member()
        const bob = await member()
        const item = await make(alice)
        await share(alice, item, { user: bob.id, role: 'editor' })
        const noItem = refused('no_such_item')
        await expect(invite(bob, item, [address()])).rejects.toMatchObject(noItem)
        await expect(invite(await member(), item, [address()])).rejects.toMatchObject(noItem)
        await update(alice, ITEMS, item.id, { trashed_at: Date.now() })
        await expect(invite(alice, item, [address()])).rejects.toMatchObject(
            refused('item_in_trash')
        )
        expect(await linksOf(alice, item)).toEqual([])
    })

    test('at most 50 addresses in one call, and 300 addresses in 10 minutes', async () => {
        const alice = await member()
        const item = await make(alice)
        const many = Array.from({ length: 51 }, address)
        await expect(invite(alice, item, many)).rejects.toMatchObject(refused('bad_arguments'))
        await expect(invite(alice, item, ['no address'])).rejects.toMatchObject(
            refused('bad_arguments')
        )
        // No mail, so the jobs of this test do not fill the mail limit of the server
        makeDemo(alice)
        for (let call = 0; call < 6; call += 1) {
            await invite(alice, item, Array.from({ length: 50 }, address))
        }
        await expect(invite(alice, item, [address()])).rejects.toMatchObject(
            refused('too_many_requests')
        )
    })

    test('a demo user sends no mail', async () => {
        const alice = await member()
        const item = await make(alice)
        makeDemo(alice)
        const far = address()
        await invite(alice, item, [far])
        expect(await linksOf(alice, item)).toHaveLength(1)
        expect(await mailTo(far)).toEqual([])
    })

    // The last test: its mails fill the mail limit of the server for some minutes
    test('150 addresses get 150 mails, also above the mail limit of the server', async () => {
        const alice = await member()
        const item = await make(alice)
        const addresses = Array.from({ length: 150 }, address)
        for (let at = 0; at < addresses.length; at += 50) {
            await invite(alice, item, addresses.slice(at, at + 50))
        }
        await server.jobs.drain({ withinMs: 60 * 60 * 1000 })

        const sent = await Promise.all(addresses.map(to => server.mail({ to, kind: 'app' })))
        expect(sent.filter(mails => mails.length === 1)).toHaveLength(150)
        const { jobs } = await server.jobs.list()
        expect(jobs.filter(job => job.name === 'drive.invite-mail')).toEqual([])
    })
})
