// WebDAV: the entry `dav.files` of drive and its hooks. Each request signs in with HTTP Basic and an app password, as a
// file client does
import { execFileSync } from 'node:child_process'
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
import { afterAll, beforeAll, describe, expect, onTestFinished, test, vi } from 'vitest'
import { MOST_SHARED_IN_A_TRASH, sharedTooOften } from '../shared/limits'
import { hiddenFaults } from '../tests/hidden-rows'

const ITEMS = 'drive/items'
const VERSIONS = 'drive/versions'

const temporary = mkdtempSync(join(tmpdir(), 'drive-dav-'))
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

async function basicOf(user: SignedInClient) {
    const made = await user.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Computer', scopes: ['dav'] }),
    })
    const { password } = (await made.json()) as { password: string }
    const email = String((await server.records.get('users', user.id))?.email)
    return `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`
}

const encoded = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/** A user with a file client. A path is below the home of drive. */
async function computer(role: 'member' | 'guest' = 'member') {
    const user = await clients.signIn(role)
    const authorization = await basicOf(user)
    const home = `/dav/files/${user.id}/drive`
    const url = (path: string) => `${home}/${encoded(path)}`
    const send = async (
        method: string,
        path: string,
        { headers, body }: { headers?: Record<string, string>; body?: string } = {}
    ) => {
        const answer = await server.fetch(url(path), {
            method,
            headers: { authorization, ...headers },
            body,
        })
        return { status: answer.status, text: await answer.text(), headers: answer.headers }
    }
    return {
        user,
        authorization,
        home,
        send,
        put: (path: string, body: string) =>
            send('PUT', path, { body, headers: { 'content-type': 'text/plain' } }),
        list: (path = '') => send('PROPFIND', path, { headers: { depth: '1' } }),
        move: (from: string, to: string, method: 'MOVE' | 'COPY' = 'MOVE') =>
            send(method, from, { headers: { destination: url(to) } }),
    }
}

/** The names that a PROPFIND of a folder gives, with no name of the folder itself. */
function namesOf({ text }: { text: string }) {
    const found = text.matchAll(/response>\s*<[^>]*href>([^<]+)<\//g)
    const hrefs = [...found].map(([, href]) => String(href))
    return hrefs
        .slice(1)
        .map(href => decodeURIComponent(href.replace(/\/$/, '').split('/').at(-1) ?? ''))
        .sort()
}

const itemOf = (owner: { id: string }, values: Row = {}): Row & { id: string } => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})
const make = (user: SignedInClient, values: Row = {}) => insert(user, ITEMS, itemOf(user, values))
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    make(user, { is_folder: true, ...values })
const share = (owner: SignedInClient, item: { id: string }, person: { id: string }, role: string) =>
    insert(owner, 'drive/shares', { id: newId(), item: item.id, user: person.id, role })

/** The items of one name that the user reads. */
const named = async (user: SignedInClient, name: string) =>
    (await rows(user, ITEMS)).filter(row => row.name === name)
const one = async (user: SignedInClient, name: string) => {
    const found = await named(user, name)
    expect(found).toHaveLength(1)
    return found[0] as Row & { id: string }
}
const versionsOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, VERSIONS)).filter(row => row.item === item.id)

const textOf = async (user: SignedInClient, file: unknown) =>
    (await user.fetch(`/api/files/${file}`)).text()

describe('the home', () => {
    test('the home lists the root items and the shared items', async () => {
        const alice = await computer()
        const bob = await computer()
        await make(alice.user, { name: 'Own.txt' })
        const folder = await makeFolder(alice.user, { name: 'Plans' })
        await make(alice.user, { name: 'Below.txt', parent: folder.id })
        const shared = await make(bob.user, { name: 'Of Bob.txt' })
        await share(bob.user, shared, alice.user, 'viewer')
        const list = await alice.list()
        expect(list.status).toBe(207)
        expect(namesOf(list)).toEqual(['Of Bob.txt', 'Own.txt', 'Plans'])
        expect(namesOf(await alice.list('Plans'))).toEqual(['Below.txt'])
    })

    test('the home of another user is refused, and no name is in the answer', async () => {
        const alice = await computer()
        const bob = await computer()
        await make(alice.user, { name: 'Secret.txt' })
        for (const path of [`${alice.home}`, `${alice.home}/Secret.txt`]) {
            const answer = await server.fetch(path, {
                method: 'PROPFIND',
                headers: { authorization: bob.authorization, depth: '1' },
            })
            expect([403, 404]).toContain(answer.status)
            expect(await answer.text()).not.toContain('Secret')
        }
    })
})

describe('a PUT', () => {
    test('a PUT makes a file with its size, type and owner', async () => {
        const { user, put, send } = await computer()
        expect((await put('Notes.txt', 'twelve bytes')).status).toBe(201)
        await server.jobs.idle()
        expect(await one(user, 'Notes.txt')).toMatchObject({
            size: 12,
            mime_type: 'text/plain',
            owner: user.id,
            created_by: user.id,
        })
        expect((await send('GET', 'Notes.txt')).text).toBe('twelve bytes')
    })

    test('a PUT over a file keeps the old content as a version', async () => {
        const { user, put, send } = await computer()
        await put('Notes.txt', 'first')
        expect((await put('Notes.txt', 'the second')).status).toBe(204)
        await server.jobs.idle()
        const item = await one(user, 'Notes.txt')
        expect(item.size).toBe(10)
        expect((await send('GET', 'Notes.txt')).text).toBe('the second')
        const versions = await versionsOf(user, item)
        expect(versions).toMatchObject([{ source: 'upload', size: 5, created_by: user.id }])
        expect(await textOf(user, versions[0]?.file)).toBe('first')
    })

    test('a viewer cannot PUT, and an editor of the folder can', async () => {
        const alice = await computer()
        const bob = await computer()
        const carol = await computer()
        const folder = await makeFolder(alice.user, { name: 'Team' })
        await share(alice.user, folder, bob.user, 'editor')
        await share(alice.user, folder, carol.user, 'viewer')
        expect((await bob.put('Team/Of Bob.txt', 'bob')).status).toBe(201)
        expect((await carol.put('Team/Of Carol.txt', 'carol')).status).toBe(403)
        expect((await carol.put('Team/Of Bob.txt', 'carol')).status).toBe(403)
        await server.jobs.idle()
        expect(namesOf(await alice.list('Team'))).toEqual(['Of Bob.txt'])
        expect(await versionsOf(alice.user, await one(alice.user, 'Of Bob.txt'))).toEqual([])
    })

    test('read-only access refuses a PUT', async () => {
        const { user, put } = await computer()
        await put('Kept.txt', 'before')
        await insert(manager, 'core/org_pkg_access', {
            id: newId(),
            user: user.id,
            pkg: 'drive',
            access: 'readonly',
        })
        expect((await put('Kept.txt', 'after')).status).toBe(403)
        expect((await put('New.txt', 'after')).status).toBe(403)
        await server.jobs.idle()
        expect(await versionsOf(user, await one(user, 'Kept.txt'))).toEqual([])
        expect(await named(user, 'New.txt')).toEqual([])
    })
})

const number = (sql: string, ...values: string[]) =>
    database(db => Number(db.prepare(sql).get(...values)?.n ?? 0))
const usedBy = (user: { id: string }) =>
    number('SELECT bytes AS n FROM core_storage_usage WHERE entry = ?', `drive:${user.id}`)
const filesHeld = () => number('SELECT count(*) AS n FROM _file_refs')

/** Room for `bytes` more for each user, counted from what `user` uses now. */
async function room(user: { id: string }, bytes: number) {
    const name = 'storage_limit_bytes'
    const made = (await rows(manager, 'core/settings')).find(row => row.name === name)
    const row =
        made ??
        (await insert(manager, 'core/settings', { id: newId(), app: 'core', name, value: 0 }))
    const id = String(row.id)
    const value = usedBy(user)
    onTestFinished(async () => {
        await update(manager, 'core/settings', id, { value: 0 })
    })
    await update(manager, 'core/settings', id, { value: value + bytes })
}

// A file client gives no size, so `dav` asks for room for one byte before the write
describe('a full storage', () => {
    const FULL = 'The storage is full. Nothing changed.'

    async function filled() {
        const alice = await computer()
        await alice.send('MKCOL', 'Source')
        await alice.put('Source/In it.txt', 'in it')
        await alice.put('First.txt', 'first')
        await server.jobs.idle()
        await room(alice.user, 0)
        return { alice, before: { used: usedBy(alice.user), files: filesHeld() } }
    }

    test.each([
        ['a PUT of a new file', 'PUT', 'New.txt'],
        ['a PUT over a file', 'PUT', 'First.txt'],
        ['a COPY of a file', 'COPY', 'First.txt'],
        ['a COPY of a folder with a file', 'COPY', 'Source'],
    ])('%s gives 507 with the text, and leaves nothing', async (_, method, path) => {
        const { alice, before } = await filled()
        const answer =
            method === 'PUT'
                ? await alice.put(path, 'changed')
                : await alice.move(path, 'Copy', 'COPY')
        expect(answer.status).toBe(507)
        expect(answer.text).toContain(FULL)
        await server.jobs.idle()
        expect(namesOf(await alice.list())).toEqual(['First.txt', 'Source'])
        expect((await alice.send('GET', 'First.txt')).text).toBe('first')
        expect(await versionsOf(alice.user, await one(alice.user, 'First.txt'))).toEqual([])
        expect([usedBy(alice.user), filesHeld()]).toEqual([before.used, before.files])
        expect(hiddenFaults(temporary)).toEqual([])
    })

    test('a MKCOL, a MOVE, a rename and a COPY of empty folders work', async () => {
        const { alice } = await filled()
        expect((await alice.send('MKCOL', 'Made')).status).toBe(201)
        expect((await alice.move('First.txt', 'Made/First.txt')).status).toBe(201)
        expect((await alice.move('Made/First.txt', 'Made/Renamed.txt')).status).toBe(201)
        await alice.send('MKCOL', 'Made/Empty')
        await alice.move('Made/Renamed.txt', 'Renamed.txt')
        expect((await alice.move('Made', 'Folders', 'COPY')).status).toBe(201)
        await server.jobs.idle()
        expect(namesOf(await alice.list('Folders'))).toEqual(['Empty'])
    })

    test('a PUT over a file asks for the storage of its owner', async () => {
        const alice = await computer()
        const bob = await computer()
        const team = await makeFolder(alice.user, { name: 'Team' })
        await share(alice.user, team, bob.user, 'editor')
        await alice.put('Team/Of Alice.txt', 'x'.repeat(200))
        await bob.put('Of Bob.txt', 'x'.repeat(600))
        await server.jobs.idle()
        // Bob is over this limit. Alice has room, also for the version of the old content
        await room(alice.user, 250)
        expect((await bob.put('New of Bob.txt', 'new')).status).toBe(507)
        expect((await bob.put('Team/Of Alice.txt', 'changed')).status).toBe(204)
    })

    test('read-only access is refused before the question about room', async () => {
        const { alice } = await filled()
        const row = { id: newId(), user: alice.user.id, pkg: 'drive', access: 'readonly' }
        await insert(manager, 'core/org_pkg_access', row)
        for (const path of ['First.txt', 'New.txt']) {
            expect((await alice.put(path, 'changed')).status).toBe(403)
        }
    })
})

// macOS and others send a name with the accents apart (NFD), and `dav` finds a row by the bytes of the path (G224)
describe('a name with the accents apart', () => {
    const cafe = 'Cafe\u0301.txt'
    const folder = 'Cre\u0301mes'

    test('a PUT, a GET and a second PUT are one file with one version', async () => {
        const { user, put, send } = await computer()
        expect((await put(cafe, 'first')).status).toBe(201)
        expect((await send('GET', cafe)).text).toBe('first')
        expect((await put(cafe, 'second')).status).toBe(204)
        await server.jobs.idle()
        const item = await one(user, cafe)
        expect((await rows(user, ITEMS)).map(row => row.id)).toEqual([item.id])
        expect(await versionsOf(user, item)).toHaveLength(1)
    })

    test('a MKCOL, a PUT in it and a MOVE keep the bytes of the names', async () => {
        const { user, put, send, move, list } = await computer()
        expect((await send('MKCOL', folder)).status).toBe(201)
        expect((await put(`${folder}/${cafe}`, 'in it')).status).toBe(201)
        expect((await send('GET', `${folder}/${cafe}`)).text).toBe('in it')
        await put('Plain.txt', 'plain')
        expect((await move('Plain.txt', `${folder}/Pure\u0301e.txt`)).status).toBe(201)
        expect((await send('GET', `${folder}/Pure\u0301e.txt`)).text).toBe('plain')
        expect(namesOf(await list(folder))).toEqual([cafe, 'Pure\u0301e.txt'])
        expect(namesOf(await list())).toEqual([folder])
        expect(await named(user, folder)).toHaveLength(1)
    })

    test('a later write of another field keeps the name, and a rename gives NFC', async () => {
        const { user, put, send } = await computer()
        await put(cafe, 'first')
        const item = await one(user, cafe)
        const into = await makeFolder(user, { name: 'Into' })
        await update(user, ITEMS, item.id, { description: 'Of the cafe', parent: into.id })
        await update(user, ITEMS, item.id, { trashed_at: Date.now() })
        await update(user, ITEMS, item.id, { trashed_at: null })
        await server.jobs.idle()
        expect((await server.records.get(ITEMS, item.id))?.name).toBe(cafe)
        expect((await send('GET', `Into/${cafe}`)).text).toBe('first')
        await update(user, ITEMS, item.id, { name: 'The\u0301.txt' })
        expect((await server.records.get(ITEMS, item.id))?.name).toBe('Th\u00e9.txt')
    })
})

describe('a write that the user may not make', () => {
    type Computer = Awaited<ReturnType<typeof computer>>

    async function setLevel(user: { id: string }, access: string) {
        const row = { id: newId(), user: user.id, pkg: 'drive', access }
        await insert(manager, 'core/org_pkg_access', row)
    }

    /** A folder with one file, of `owner`. */
    async function plans(owner: Computer) {
        expect((await owner.send('MKCOL', 'Secret plans')).status).toBe(201)
        expect((await owner.put('Secret plans/Secret.txt', 'secret')).status).toBe(201)
    }

    async function shared(role: 'member' | 'guest') {
        const owner = await computer()
        const other = await computer(role)
        await plans(owner)
        await share(owner.user, await one(owner.user, 'Secret plans'), other.user, 'editor')
        await server.jobs.idle()
        return { owner, other, home: other.home }
    }

    async function limited(access: 'none' | 'readonly') {
        const owner = await computer()
        await plans(owner)
        await setLevel(owner.user, access)
        return { owner, other: owner, home: owner.home }
    }

    const cases: [string, () => Promise<{ owner: Computer; other: Computer; home: string }>][] = [
        ['a guest who is editor', () => shared('guest')],
        [
            'a stranger',
            async () => {
                const owner = await computer()
                await plans(owner)
                return { owner, other: await computer(), home: owner.home }
            },
        ],
        ['the level none', () => limited('none')],
        ['the level readonly', () => limited('readonly')],
    ]

    // With the level `none` the folder is not there for the person: a new name in it has no parent (409)
    const statusesOf = (who: string, method: string) => {
        if (who !== 'the level none') return [403, 404]
        return method === 'PUT' || method === 'MKCOL' ? [409] : [404]
    }

    test.each(cases)('%s writes nothing, and no name is in the answer', async (who, make) => {
        const { owner, other, home } = await make()
        const before = (await rows(owner.user, ITEMS)).map(row => [row.name, row.updated]).sort()
        const path = (name: string) => `${home}/${encoded(name)}`
        const writes: [string, string, Record<string, string>?][] = [
            ['PUT', 'Secret plans/Secret.txt'],
            ['PUT', 'Secret plans/New.txt'],
            ['MKCOL', 'Secret plans/New'],
            ['MOVE', 'Secret plans/Secret.txt', { destination: path('Moved.txt') }],
            ['COPY', 'Secret plans/Secret.txt', { destination: path('Copied.txt') }],
            ['DELETE', 'Secret plans/Secret.txt'],
        ]
        for (const [method, name, headers] of writes) {
            const answer = await server.fetch(path(name), {
                method,
                headers: { authorization: other.authorization, ...headers },
                body: method === 'PUT' ? 'changed' : undefined,
            })
            expect(statusesOf(who, method), `${method} ${name}`).toContain(answer.status)
            expect(await answer.text(), `${method} ${name}`).not.toContain('Secret')
        }
        await server.jobs.idle()
        const after = (await rows(owner.user, ITEMS)).map(row => [row.name, row.updated]).sort()
        expect(after).toEqual(before)
    })
})

describe('the tree', () => {
    test('the rows of rights agree with the tree after a copy, a delete and a move out', async () => {
        const alice = await computer()
        const bob = await computer()
        const team = await makeFolder(alice.user, { name: 'Team' })
        await share(alice.user, team, bob.user, 'editor')
        await alice.send('MKCOL', 'Team/Drafts')
        await alice.put('Team/Drafts/Plan.txt', 'plan')
        expect((await alice.move('Team/Drafts', 'Team/Copies', 'COPY')).status).toBe(201)
        expect((await alice.send('DELETE', 'Team/Copies')).status).toBe(204)
        expect((await alice.move('Team/Drafts', 'Drafts')).status).toBe(201)
        await server.jobs.idle()
        expect(hiddenFaults(temporary)).toEqual([])
    })

    test('MKCOL, MOVE and COPY keep the names and the access', async () => {
        const alice = await computer()
        const bob = await computer()
        const team = await makeFolder(alice.user, { name: 'Team' })
        await share(alice.user, team, bob.user, 'editor')
        expect((await alice.send('MKCOL', 'Team/Drafts')).status).toBe(201)
        await alice.put('Plan.txt', 'plan')
        expect((await alice.move('Plan.txt', 'Team/Drafts/Plan.txt')).status).toBe(201)
        expect((await alice.move('Team/Drafts', 'Team/Copies', 'COPY')).status).toBe(201)
        await server.jobs.idle()
        expect(namesOf(await bob.list('Team'))).toEqual(['Copies', 'Drafts'])
        expect(namesOf(await bob.list('Team/Copies'))).toEqual(['Plan.txt'])
        expect((await bob.send('GET', 'Team/Copies/Plan.txt')).text).toBe('plan')
        // Out of the shared folder: the access ends
        expect((await alice.move('Team/Drafts', 'Drafts')).status).toBe(201)
        expect(namesOf(await bob.list('Team'))).toEqual(['Copies'])
        expect((await named(bob.user, 'Plan.txt')).map(row => row.size)).toHaveLength(1)
    })

    test('a MOVE follows the move rules of the caller', async () => {
        const alice = await computer()
        const bob = await computer()
        const folder = await makeFolder(alice.user, { name: 'Team' })
        await make(alice.user, { name: 'Hers.txt', parent: folder.id })
        await share(alice.user, folder, bob.user, 'editor')
        await server.jobs.idle()
        // Only the owner of an item takes it to the tree of another person
        expect((await bob.move('Team/Hers.txt', 'Taken.txt')).status).toBe(403)
        await alice.send('MKCOL', 'Team/Inner')
        expect((await alice.move('Team', 'Team/Inner/Team')).status).toBe(403)
        await bob.send('MKCOL', 'Mine')
        await bob.put('Mine/Of Bob.txt', 'bob')
        expect((await bob.move('Mine', 'Team/Mine')).status).toBe(201)
        await bob.send('MKCOL', 'Other')
        // A folder with an item of another person does not leave its tree
        await alice.put('Team/Mine/Of Alice.txt', 'alice')
        expect((await bob.move('Team/Mine', 'Other/Mine')).status).toBe(403)
    })

    // Such a folder is in the tree of its document, here the tree of Carol
    test('a MOVE into and out of a folder attached to a document follows that tree', async () => {
        const alice = await computer()
        const bob = await computer()
        const carol = await computer()
        const top = await makeFolder(carol.user, { name: 'Of Carol' })
        await share(carol.user, top, alice.user, 'editor')
        await share(carol.user, top, bob.user, 'editor')
        const doc = await make(alice.user, { name: 'Document', parent: top.id })
        const target = await makeFolder(alice.user, { name: 'Attached', attached_to: doc.id })
        const plain = await makeFolder(alice.user, { name: 'Plain' })
        for (const item of [plain, target]) await share(alice.user, item, bob.user, 'editor')
        await alice.send('MKCOL', 'Plain/Mixed')
        await bob.put('Plain/Mixed/Of Bob.txt', 'bob')
        await alice.put('Plain/Outside.txt', 'alice')
        await alice.put('Attached/Inside.txt', 'alice')
        await alice.put('Of Carol/Beside.txt', 'alice')
        await alice.send('MKCOL', 'Own')
        await server.jobs.idle()
        const moved = async (who: typeof alice, from: string, to: string) =>
            (await who.move(from, to)).status
        expect(await moved(alice, 'Plain/Mixed', 'Attached/Mixed')).toBe(403)
        expect((await named(carol.user, 'Of Bob.txt')).length).toBe(0)
        expect(await moved(bob, 'Plain/Outside.txt', 'Attached/Outside.txt')).toBe(403)
        expect(await moved(bob, 'Attached/Inside.txt', 'Plain/Inside.txt')).toBe(403)
        // `Of Carol` and the attached folder are one tree
        expect(await moved(bob, 'Attached/Inside.txt', 'Of Carol/Inside.txt')).toBe(201)
        expect(await moved(bob, 'Of Carol/Beside.txt', 'Attached/Beside.txt')).toBe(201)
        expect(await moved(alice, 'Own', 'Attached/Own')).toBe(201)
    })

    test('a copy that runs is in no list', async () => {
        const alice = await computer()
        const folder = await makeFolder(alice.user, { name: 'Source' })
        await make(alice.user, { name: 'In it.txt', parent: folder.id })
        // The mark of a copy that is not complete, which only the server sets
        const copy = itemOf(alice.user, { name: 'Running', is_folder: true, trashed_at: 1 })
        await server.records.create(ITEMS, copy)
        expect(namesOf(await alice.list())).toEqual(['Source'])
        await expect(update(alice.user, ITEMS, copy.id, { trashed_at: null })).rejects.toThrow()
        // A copy that ends has no mark, and shows with its items
        expect((await alice.move('Source', 'Copy', 'COPY')).status).toBe(201)
        await server.jobs.idle()
        expect(namesOf(await alice.list())).toEqual(['Copy', 'Source'])
        expect(namesOf(await alice.list('Copy'))).toEqual(['In it.txt'])
        expect((await one(alice.user, 'Copy')).trashed_at).toBeNull()
        expect((await named(alice.user, 'In it.txt')).map(row => row.trashed_at)).toEqual([
            null,
            null,
        ])
    })

    // An item in the trash does not hold its name
    test('a PUT, a MOVE and a COPY take the name of an item in the trash', async () => {
        const alice = await computer()
        for (const name of ['Put.txt', 'Move.txt', 'Copy.txt']) {
            await alice.put(name, 'old')
            expect((await alice.send('DELETE', name)).status).toBe(204)
        }
        await alice.put('Other.txt', 'other')
        expect((await alice.put('Put.txt', 'new')).status).toBe(201)
        expect((await alice.move('Other.txt', 'Copy.txt', 'COPY')).status).toBe(201)
        expect((await alice.move('Other.txt', 'Move.txt')).status).toBe(201)
        expect(namesOf(await alice.list())).toEqual(['Copy.txt', 'Move.txt', 'Put.txt'])
    })

    // Many programs save in this way
    test('a save by a MOVE of a temporary file over the file, and a restore of the old files', async () => {
        const alice = await computer()
        await alice.put('Doc.txt', 'first')
        for (const text of ['second', 'third']) {
            await alice.put('Doc.tmp', text)
            expect((await alice.move('Doc.tmp', 'Doc.txt')).status).toBe(204)
            expect(namesOf(await alice.list())).toEqual(['Doc.txt'])
            expect((await alice.send('GET', 'Doc.txt')).text).toBe(text)
        }
        const old = (await rows(alice.user, ITEMS)).filter(row => row.trashed_at !== null)
        expect(old.map(row => row.name)).toEqual(['Doc.txt', 'Doc.txt'])
        for (const item of old) {
            await update(alice.user, ITEMS, String(item.id), { trashed_at: null })
        }
        await server.jobs.idle()
        expect(namesOf(await alice.list())).toEqual(['Doc (1).txt', 'Doc (2).txt', 'Doc.txt'])
        expect((await alice.send('GET', 'Doc.txt')).text).toBe('third')
    })

    // `dav` moves the old item to the trash and keeps the moved one, so what hangs on the old id stays there
    test('a MOVE over a file gives it a new id, and the shares stay with the old item', async () => {
        const alice = await computer()
        const bob = await computer()
        await alice.put('Shared.txt', 'old')
        const old = await one(alice.user, 'Shared.txt')
        await share(alice.user, old, bob.user, 'viewer')
        await alice.put('Shared.tmp', 'new')
        await alice.move('Shared.tmp', 'Shared.txt')
        const live = (await named(alice.user, 'Shared.txt')).filter(row => row.trashed_at === null)
        expect(live.map(row => row.id)).not.toContain(old.id)
        const shared = (await rows(alice.user, 'drive/shares')).map(row => row.item)
        expect(shared).toContain(old.id)
        expect(shared).not.toContain(live[0]?.id)
        expect(namesOf(await bob.list())).toEqual([])
    })

    test('a COPY over an existing file takes its place', async () => {
        const alice = await computer()
        await alice.put('A.txt', 'a')
        await alice.put('B.txt', 'b')
        expect((await alice.move('A.txt', 'B.txt', 'COPY')).status).toBe(204)
        await server.jobs.idle()
        expect(namesOf(await alice.list())).toEqual(['A.txt', 'B.txt'])
        expect((await alice.send('GET', 'B.txt')).text).toBe('a')
    })

    // The item is attached to a document and is in no folder, so it is in the root of its owner
    test('an attached file with no folder is in the root of its owner', async () => {
        const alice = await computer()
        const document = await make(alice.user, { name: 'Text.txt' })
        await make(alice.user, { name: 'Image.png', attached_to: document.id })
        expect(namesOf(await alice.list())).toEqual(['Image.png', 'Text.txt'])
    })
})

// `dav` writes the rows of a COPY with the mark of a copy, and deletes them as the user when the COPY fails
describe('a COPY that fails', () => {
    const FIRST = 'a'.repeat(200)

    const marked = (user: { id: string }) =>
        number('SELECT count(*) AS n FROM drive_items WHERE owner = ? AND trashed_at = 1', user.id)

    /** `Source` with a file, and a folder with a second file below: two steps of the COPY. */
    async function source() {
        const alice = await computer()
        for (const folder of ['Source', 'Source/Sub']) await alice.send('MKCOL', folder)
        await alice.put('Source/a.txt', FIRST)
        await alice.put('Source/Sub/b.txt', 'second')
        await server.jobs.idle()
        const before = { used: usedBy(alice.user), files: filesHeld() }
        return { alice, before }
    }

    async function expectNothingLeft(
        alice: Awaited<ReturnType<typeof computer>>,
        before: { used: number; files: number }
    ) {
        await expect.poll(() => marked(alice.user)).toBe(0)
        await server.jobs.idle()
        expect(await named(alice.user, 'Copy')).toEqual([])
        expect([usedBy(alice.user), filesHeld()]).toEqual([before.used, before.files])
        expect(hiddenFaults(temporary)).toEqual([])
    }

    // With room for one byte, the first file lands: a new row has one byte until its size is read
    test.each([
        ['first', 0],
        ['second', 1],
    ])('at the %s file leaves no row, no file and a free name', async (_, bytes) => {
        const { alice, before } = await source()
        await room(alice.user, bytes)
        expect((await alice.move('Source', 'Copy', 'COPY')).status).toBe(507)
        await expectNothingLeft(alice, before)
        expect((await alice.send('MKCOL', 'Copy')).status).toBe(201)
    })

    test('into the folder of another person leaves nothing there', async () => {
        const { alice } = await source()
        const bob = await computer()
        const team = await makeFolder(bob.user, { name: 'Team' })
        await share(bob.user, team, alice.user, 'editor')
        await server.jobs.idle()
        const before = { used: usedBy(alice.user), files: filesHeld() }
        await room(alice.user, 1)
        expect((await alice.move('Source', 'Team/Copy', 'COPY')).status).toBe(507)
        await expectNothingLeft(alice, before)
        expect(namesOf(await bob.list('Team'))).toEqual([])
    })
})

describe('a DELETE', () => {
    async function treeOf(name: string) {
        const alice = await computer()
        const folder = await makeFolder(alice.user, { name })
        const inner = await makeFolder(alice.user, { name: `${name} inner`, parent: folder.id })
        await make(alice.user, { name: `${name} file`, parent: inner.id })
        const marks = async () => {
            const found = await rows(alice.user, ITEMS)
            return Object.fromEntries(
                found.map(row => [row.name, [row.trashed_at !== null, row.trashed_root]])
            )
        }
        return { alice, folder, inner, marks }
    }

    test('a DELETE puts the tree in the trash, and the web restores it', async () => {
        const { alice, folder, marks } = await treeOf('Old')
        expect((await alice.send('DELETE', 'Old')).status).toBe(204)
        await server.jobs.idle()
        expect(await marks()).toEqual({
            Old: [true, null],
            'Old inner': [true, folder.id],
            'Old file': [true, folder.id],
        })
        expect(namesOf(await alice.list())).toEqual([])
        await update(alice.user, ITEMS, folder.id, { trashed_at: null })
        await server.jobs.idle()
        expect(await marks()).toEqual({
            Old: [false, null],
            'Old inner': [false, null],
            'Old file': [false, null],
        })
        expect(namesOf(await alice.list('Old/Old inner'))).toEqual(['Old file'])
    })

    // The walk of `dav` marks the items below as the user. The job of drive does the same, so the test stops that job
    test('the walk of dav marks the items below with their folder', async () => {
        const { alice, folder, marks } = await treeOf('Walked')
        await server.jobs.idle()
        // The job waits for a time that the clock of the server does not reach
        database(db =>
            db.exec(`CREATE TRIGGER later AFTER INSERT ON _jobs WHEN NEW.name = 'drive.mark-tree'
                BEGIN UPDATE _jobs SET run_at = run_at + 86400000 WHERE id = NEW.id; END`)
        )
        onTestFinished(() => database(db => db.exec('DROP TRIGGER later')))
        expect((await alice.send('DELETE', 'Walked')).status).toBe(204)
        await expect.poll(marks).toEqual({
            Walked: [true, null],
            'Walked inner': [true, folder.id],
            'Walked file': [true, folder.id],
        })
    })

    /** A DELETE of a folder of Alice that Bob has a share on, with `files` files in it. */
    async function deleteShared(files: number) {
        const { alice, folder } = await sharedLarge(files)
        const answer = await alice.send('DELETE', 'Large')
        const trashedAt = (await server.records.get(ITEMS, folder.id))?.trashed_at
        return { answer, trashedAt }
    }

    async function sharedLarge(files: number, role: 'editor' | 'viewer' = 'editor') {
        const alice = await computer()
        const bob = await computer()
        const folder = await makeFolder(alice.user, { name: 'Large' })
        const grant = await share(alice.user, folder, bob.user, role)
        await server.jobs.idle()
        database(db => {
            db.exec('BEGIN IMMEDIATE')
            const item = db.prepare(
                'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
            )
            const right = db.prepare(
                `INSERT INTO drive_access (id, item, share, user, role, can_write, hidden)
                 VALUES (?, ?, ?, ?, ?, ?, 0)`
            )
            const canWrite = role === 'editor' ? 1 : 0
            for (let at = 0; at < files; at += 1) {
                const id = newId()
                item.run(id, `File ${id}`, folder.id, alice.user.id)
                right.run(newId(), id, String(grant.id), bob.user.id, role, canWrite)
            }
            db.exec('COMMIT')
        })
        return { alice, bob, folder, grant }
    }

    // The count says how often the files are shared. A person who may not delete the folder learns nothing of it
    test.each([
        'a viewer',
        'the level readonly',
    ])('a DELETE by %s answers as for a small folder', async who => {
        const answers: { status: number; text: string }[] = []
        for (const files of [0, MOST_SHARED_IN_A_TRASH]) {
            const { bob } = await sharedLarge(files, who === 'a viewer' ? 'viewer' : 'editor')
            if (who === 'the level readonly') {
                const level = { id: newId(), user: bob.user.id, pkg: 'drive', access: 'readonly' }
                await insert(manager, 'core/org_pkg_access', level)
            }
            await server.jobs.idle()
            const { status, text } = await bob.send('DELETE', 'Large')
            answers.push({ status, text })
        }
        expect(answers[1]).toEqual(answers[0])
        expect(answers[1]?.text).not.toContain('shared')
    })

    // With the row of the folder, the rows are at the bound and one above it
    test('a DELETE of a tree at the bound goes to the trash', async () => {
        const { answer, trashedAt } = await deleteShared(MOST_SHARED_IN_A_TRASH - 1)
        expect(answer.status).toBe(204)
        expect(trashedAt).toBeGreaterThan(0)
    })

    test('a DELETE of a tree that is shared too often is refused with the text', async () => {
        const { answer, trashedAt } = await deleteShared(MOST_SHARED_IN_A_TRASH)
        expect(answer.status).toBe(403)
        const moreThan = { moreThan: MOST_SHARED_IN_A_TRASH }
        expect(answer.text).toContain(sharedTooOften('trash', moreThan))
        expect(trashedAt).toBeNull()
    })
})

describe('a GET and the alias', () => {
    test('a range gives 206', async () => {
        const { put, send } = await computer()
        await put('Digits.txt', '0123456789')
        const answer = await send('GET', 'Digits.txt', { headers: { range: 'bytes=2-4' } })
        expect(answer.status).toBe(206)
        expect(answer.text).toBe('234')
    })

    test('the address /drive works with Basic, and the page opens with no Basic', async () => {
        const alice = await computer()
        await make(alice.user, { name: 'Own.txt' })
        const path = `/drive/files/${alice.user.id}/drive`
        const list = await server.fetch(path, {
            method: 'PROPFIND',
            headers: { authorization: alice.authorization, depth: '1' },
        })
        expect(list.status).toBe(207)
        expect(namesOf({ text: await list.text() })).toEqual(['Own.txt'])
        // A method of WebDAV with no sign-in asks for Basic
        const unsigned = await server.fetch('/drive', { method: 'PROPFIND' })
        expect(unsigned.status).toBe(401)
        expect(unsigned.headers.get('www-authenticate')).toContain('Basic')
        // A browser gets the web shell, and no Basic dialog
        const page = await server.fetch('/drive')
        expect(page.status).toBe(200)
        expect(page.headers.get('content-type')).toContain('text/html')
        expect(page.headers.get('www-authenticate')).toBeNull()
    })

    // Below the default of `files.maxUploadMb`, which the test server does not change
    test('an upload of 90 MB does not grow the memory of the server', async () => {
        const { authorization, home } = await computer()
        const memory = () =>
            Number(execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)])) / 1024
        const body = Buffer.alloc(90 * 1024 * 1024, 7)
        const before = memory()
        let peak = before
        const timer = setInterval(() => {
            peak = Math.max(peak, memory())
        }, 20)
        onTestFinished(() => clearInterval(timer))
        const answer = await server.fetch(`${home}/Large.bin`, {
            method: 'PUT',
            headers: { authorization },
            body,
        })
        expect(answer.status).toBe(201)
        // A server that holds the upload in memory grows by all of it
        expect(Math.max(peak, memory()) - before).toBeLessThan(45)
    })

    test('a share with a group is not reachable over WebDAV', async () => {
        const alice = await computer()
        const bob = await computer()
        const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
        const seat = { id: newId(), group_id: group.id, user: bob.user.id }
        await insert(manager, 'group_members', seat)
        const folder = await makeFolder(alice.user, { name: 'Crew files' })
        await make(alice.user, { name: 'For the crew.txt', parent: folder.id })
        const values = { id: newId(), item: folder.id, group_id: group.id, role: 'viewer' }
        await insert(alice.user, 'drive/shares', values)
        await server.jobs.idle()
        expect((await named(bob.user, 'For the crew.txt')).length).toBe(1)
        // G161: the home has only the items that a row gives to the person, and a path starts in the home
        expect(namesOf(await bob.list())).toEqual([])
        expect((await bob.send('GET', 'Crew files/For the crew.txt')).status).toBe(404)
    })
})
