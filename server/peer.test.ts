// A peer of drive, as text and calc are. The test starts a copy of the app with core, drive and the fixture package
// `drivestub`.
import {
    cpSync,
    globSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import { createAuth, memoryStorage } from '@ferrobase/client/auth'
import { startServer } from '@ferrobase/client/testing'
import {
    denied,
    insert,
    rows,
    type SignedInClient,
    type TestServer,
    testClients,
    unseen,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

const root = resolve(import.meta.dirname, '../../..')
const drive = resolve(import.meta.dirname, '..')
const ITEMS = 'drive/items'
const COMMENTS = 'drivestub/comments'
const COPIES = ['schema/drive-rules.ts', 'schema/through-group.ts']

function appWithStub() {
    const scratch = mkdtempSync(join(tmpdir(), 'drive-peer-'))
    const app = join(scratch, 'app')
    const appParts = ['package.json', 'tsconfig.json', 'users.ts', 'migrations', 'packages/core']
    for (const path of appParts) cpSync(join(root, path), join(app, path), { recursive: true })
    const copy = join(app, 'packages/drive')
    const parts = ['manifest.ts', 'package.json', 'tsconfig.json', 'schema.ts', 'schema']
    for (const part of [...parts, 'server', 'shared', 'migrations']) {
        cpSync(join(drive, part), join(copy, part), { recursive: true })
    }
    const stub = join(app, 'packages/drivestub')
    cpSync(join(drive, 'tests/fixtures/packages/drivestub'), stub, { recursive: true })
    // `tsconfig.json` of a package extends this generated file
    for (const pkg of [copy, stub]) writeFileSync(join(pkg, 'tsconfig.ferrobase.json'), '{}')
    symlinkSync(join(root, 'node_modules'), join(app, 'node_modules'))
    // `@ferrobase/client` is `link:../ferrobase/client`
    symlinkSync(resolve(root, '../ferrobase'), join(scratch, 'ferrobase'))
    // The copy has no web part, and `uniwind` asks for a style sheet
    const packageFile = join(app, 'package.json')
    const { dependencies, ...rest } = JSON.parse(readFileSync(packageFile, 'utf8'))
    delete dependencies.uniwind
    writeFileSync(packageFile, JSON.stringify({ ...rest, dependencies }))
    mkdirSync(join(app, 'app'))
    writeFileSync(join(app, 'app/index.tsx'), 'export default () => null\n')
    return { dir: app, remove: () => rmSync(scratch, { recursive: true, force: true }) }
}

let app: ReturnType<typeof appWithStub>
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient
const temporary = mkdtempSync(join(tmpdir(), 'drive-peer-data-'))

beforeAll(async () => {
    app = appWithStub()
    const binary = process.env.FERROBASE_BIN ?? resolve(root, '../ferrobase/ferrobase')
    // The server makes its data directory below it, for `addSeat`
    vi.stubEnv('TMPDIR', temporary)
    server = await startServer({ app: app.dir, env: 'test', binary }).finally(() =>
        vi.unstubAllEnvs()
    )
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
    app?.remove()
    rmSync(temporary, { recursive: true, force: true })
})

/**
 * Writes a membership to the database file, past the server. Core refuses a guest as a new member of a group, and deletes
 * a membership after a change to guest, so only a raw write gives the state that the rules must still refuse.
 */
function addSeat(id: string, group: string, user: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const database = new DatabaseSync(join(temporary, String(path)))
    try {
        database.exec('PRAGMA busy_timeout = 20000')
        const insertSeat = 'INSERT INTO group_members (id, group_id, user) VALUES (?, ?, ?)'
        database.prepare(insertSeat).run(id, group, user)
    } finally {
        database.close()
    }
}

const member = () => clients.signIn('member')

const make = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, {
        id: newId(),
        name: `File ${newId()}`,
        is_folder: false,
        owner: user.id,
        ...values,
    })

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, 'drive/shares', { id: newId(), item: item.id, role: 'viewer', ...values })

const commentOn = (item: { id: string }) => ({ id: newId(), item: item.id, body: 'Hello' })

const groupNow = () => insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })

const roleOf = async ({ connection }: SignedInClient, item: { id: string }) =>
    (await connection.call('drivestub.role' as never, item.id as never)) as unknown as string | null

const roleOfUser = async (
    { connection }: SignedInClient,
    user: { id: string },
    item: { id: string }
) => {
    const ask = { user: user.id, item: item.id }
    return (await connection.call('drivestub.roleOfUser' as never, ask as never)) as unknown
}

const moveAs = ({ connection }: SignedInClient, item: { id: string }, parent: { id: string }) => {
    const ask = { item: item.id, parent: parent.id }
    return connection.call('drivestub.move' as never, ask as never)
}

const commentIds = async (user: SignedInClient) => (await rows(user, COMMENTS)).map(row => row.id)

describe('a peer of drive', () => {
    test('the fixture has the rule files of drive with no change', () => {
        for (const file of COPIES) {
            const copy = join(drive, 'tests/fixtures/packages/drivestub', file)
            expect(readFileSync(copy, 'utf8'), file).toBe(readFileSync(join(drive, file), 'utf8'))
        }
    })

    test('a peer names the items of drive and uses its rules', async () => {
        const owner = await member()
        const viewer = await member()
        const person = await member()
        const stranger = await member()
        const item = await make(owner)
        const byOwner = await insert(owner, COMMENTS, commentOn(item))
        await share(owner, item, { user: viewer.id })
        const group = await groupNow()
        const seat = { id: newId(), group_id: group.id, user: person.id }
        await insert(manager, 'group_members', seat)
        await share(owner, item, { group_id: group.id, role: 'editor' })

        for (const reader of [owner, viewer, person]) {
            expect(await commentIds(reader)).toContain(byOwner.id)
        }
        expect(await commentIds(stranger)).not.toContain(byOwner.id)

        for (const writer of [owner, person]) await insert(writer, COMMENTS, commentOn(item))
        await expect(insert(viewer, COMMENTS, commentOn(item))).rejects.toMatchObject(denied)
        await expect(insert(stranger, COMMENTS, commentOn(item))).rejects.toMatchObject(denied)
        await expect(update(viewer, COMMENTS, byOwner.id, { body: 'No' })).rejects.toMatchObject(
            denied
        )
        await expect(update(stranger, COMMENTS, byOwner.id, { body: 'No' })).rejects.toMatchObject(
            unseen
        )
        await update(person, COMMENTS, byOwner.id, { body: 'Yes' })
    })

    test('roleOn gives the strongest role of two shares', async () => {
        const owner = await member()
        const person = await member()
        const stranger = await member()
        const item = await make(owner)
        const group = await groupNow()
        const seat = { id: newId(), group_id: group.id, user: person.id }
        await insert(manager, 'group_members', seat)
        const direct = await share(owner, item, { user: person.id })
        await share(owner, item, { group_id: group.id, role: 'commentor' })
        expect(await roleOf(person, item)).toBe('commentor')
        await update(owner, 'drive/shares', direct.id, { role: 'editor' })
        expect(await roleOf(person, item)).toBe('editor')
        expect(await roleOf(owner, item)).toBe('owner')
        expect(await roleOf(stranger, item)).toBeNull()
        expect(await roleOf(person, { id: newId() })).toBeNull()
    })

    test('roleOn gives a disabled user nothing', async () => {
        const owner = await member()
        const person = await member()
        const item = await make(owner)
        await share(owner, item, { user: person.id, role: 'editor' })
        const roles = async () => [
            await roleOfUser(manager, owner, item),
            await roleOfUser(manager, person, item),
        ]
        expect(await roles()).toEqual(['owner', 'editor'])

        const auth = createAuth({
            url: server.url,
            storage: memoryStorage(),
            plainStorage: memoryStorage(),
        })
        await auth.signIn('admin@tinycld.org', 'AdminPass1234!')
        await auth.reauth({ password: 'AdminPass1234!' })
        for (const user of [owner, person]) {
            user.connection.close()
            await auth.admin.update(user.id, { disabled: true })
        }

        expect(await roles()).toEqual([null, null])
    })

    test('a hidden row of access gives a peer nothing', async () => {
        const owner = await member()
        const person = await member()
        const item = await make(owner)
        const comment = await insert(owner, COMMENTS, commentOn(item))
        await share(owner, item, { user: person.id, role: 'editor' })
        expect(await commentIds(person)).toContain(comment.id)

        for (const row of await rows(owner, 'drive/access')) {
            if (row.item === item.id) {
                await server.records.update('drive/access', String(row.id), { hidden: true })
            }
        }

        expect(await commentIds(person)).not.toContain(comment.id)
        await expect(insert(person, COMMENTS, commentOn(item))).rejects.toMatchObject(denied)
        expect(await roleOf(person, item)).toBeNull()
        expect(await commentIds(owner)).toContain(comment.id)
        expect(await roleOf(owner, item)).toBe('owner')
    })

    test("a peer's rule refuses a trashed item at once", async () => {
        const owner = await member()
        const person = await member()
        const folder = await make(owner, { is_folder: true })
        await share(owner, folder, { user: person.id, role: 'editor' })
        const file = await make(owner, { parent: folder.id })
        const comment = await insert(owner, COMMENTS, commentOn(file))
        expect(await commentIds(person)).toContain(comment.id)

        await update(owner, ITEMS, folder.id, { trashed_at: Date.now() })

        expect(await commentIds(person)).not.toContain(comment.id)
        await expect(insert(person, COMMENTS, commentOn(file))).rejects.toMatchObject(denied)
        expect(await roleOf(person, file)).toBeNull()
        expect(await commentIds(owner)).toContain(comment.id)
    })

    test('a move of server code as the caller has the checks of a move', async () => {
        const alice = await member()
        const mallory = await member()
        const folder = await make(alice, { is_folder: true })
        await share(alice, folder, { user: mallory.id, role: 'editor' })
        const mine = await make(mallory, { is_folder: true })
        await share(mallory, mine, { user: alice.id })
        const inside = await make(mallory, { is_folder: true, parent: folder.id })
        const file = await make(alice, { parent: folder.id })

        await expect(moveAs(mallory, folder, mine)).rejects.toMatchObject({
            code: 'rejected',
            reason: 'no_such_folder',
        })
        await moveAs(mallory, file, inside)
        const moved = (await rows(alice, ITEMS)).find(row => row.id === file.id)
        expect(moved?.parent).toBe(inside.id)
    })

    test('a peer keeps the content of now as a version, one time for each file', async () => {
        const owner = await member()
        const upload = async (text: string) => {
            const answer = await owner.fetch('/api/files', {
                method: 'POST',
                headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
                body: text,
            })
            return ((await answer.json()) as { id: string }).id
        }
        const item = await make(owner, { file: await upload('one'), size: 3 })
        const keep = async (input: Row) =>
            (await owner.connection.call(
                'drivestub.keep' as never,
                { item: item.id, ...input } as never
            )) as unknown as Row
        const versions = async () =>
            (await rows(owner, 'drive/versions')).filter(row => row.item === item.id)
        const editors: Row[] = [{ user: owner.id, name: 'Ann' }, { name: 'A guest' }]
        const auto = { source: 'auto', editors, state: await upload('state') }

        expect(await keep(auto)).toEqual({ version: expect.any(String) })
        // A job that runs again
        expect(await keep({ source: 'auto' })).toEqual({ skipped: 'same_file' })
        const [first] = await versions()
        expect(first).toMatchObject({ source: 'auto', editors, owner: owner.id, size: 3 })
        expect(first?.state).toBe(auto.state)
        // A person can name the same content
        expect(await keep({ source: 'user', label: 'Draft' })).toEqual({
            version: expect.any(String),
        })
        expect(await versions()).toHaveLength(2)

        // A client cannot change the file: the server of a peer writes it, after it kept the content of now
        const next = { file: await upload('two'), size: 3 }
        await server.records.update(ITEMS, item.id, next)
        expect(await keep({ source: 'auto' })).toEqual({ version: expect.any(String) })

        const folder = await make(owner, { is_folder: true })
        const ofFolder = (await owner.connection.call(
            'drivestub.keep' as never,
            { item: folder.id, source: 'auto' } as never
        )) as unknown
        expect(ofFolder).toEqual({ skipped: 'no_file' })
    })

    test('an item follows its own choice of automatic versions, else the organization', async () => {
        const owner = await member()
        const item = await make(owner)
        const isOn = async () =>
            (await owner.connection.call(
                'drivestub.autoOn' as never,
                item.id as never
            )) as unknown as boolean
        const choose = (auto_versions: string | null) =>
            update(owner, ITEMS, item.id, { auto_versions })
        const setting = { id: newId(), app: 'drive', name: 'auto_versions_default' }

        expect(await isOn()).toBe(false)
        await insert(manager, 'core/settings', { ...setting, value: true })
        expect(await isOn()).toBe(true)
        await choose('off')
        expect(await isOn()).toBe(false)
        await update(manager, 'core/settings', setting.id, { value: false })
        await choose('on')
        expect(await isOn()).toBe(true)
        await choose(null)
        expect(await isOn()).toBe(false)
    })

    test('a group gives a guest nothing', async () => {
        const owner = await member()
        const guest = await clients.signIn('guest')
        const inGroup = await member()
        const item = await make(owner, { is_folder: true })
        const group = await groupNow()
        await share(owner, item, { group_id: group.id, role: 'editor' })
        const comment = await insert(owner, COMMENTS, commentOn(item))
        const seat = newId()
        addSeat(seat, group.id, guest.id)
        // The control: a member with the same membership row reads, so only the role of the guest stops the guest
        addSeat(newId(), group.id, inGroup.id)
        expect((await rows(inGroup, ITEMS)).map(row => row.id)).toContain(item.id)
        expect(await commentIds(inGroup)).toContain(comment.id)
        expect(await roleOf(inGroup, item)).toBe('editor')
        const seats = await rows(manager, 'group_members')
        expect(seats.map(row => row.id)).toContain(seat)
        // With full access to both packages, only the rules refuse
        for (const pkg of ['drive', 'drivestub']) {
            const row = { id: newId(), user: guest.id, pkg, access: 'full' }
            await insert(manager, 'core/org_pkg_access', row)
        }

        expect((await rows(guest, ITEMS)).map(row => row.id)).not.toContain(item.id)
        expect(await commentIds(guest)).not.toContain(comment.id)
        expect(await roleOf(guest, item)).toBeNull()
        await expect(update(guest, ITEMS, item.id, { name: 'No' })).rejects.toMatchObject(unseen)
        await expect(make(guest, { parent: item.id })).rejects.toMatchObject(denied)
        await expect(insert(guest, COMMENTS, commentOn(item))).rejects.toMatchObject(denied)
    })
})

const TYPE = 'application/x-drivestub'

const upload = async (user: SignedInClient, text: string, type = TYPE) => {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': type, 'x-file-name': 'a.txt' },
        body: text,
    })
    return ((await answer.json()) as { id: string }).id
}

const document = async (owner: SignedInClient, text: string, type = TYPE) =>
    make(owner, { file: await upload(owner, text, type), size: text.length, mime_type: type })

const callAs = async ({ connection }: SignedInClient, name: string, args: Row) =>
    (await connection.call(name as never, args as never)) as unknown as Row

const textOfFile = async (user: SignedInClient, file: unknown) =>
    (await user.fetch(`/api/files/${String(file)}`)).text()

const itemNow = async (user: SignedInClient, item: { id: string }) => {
    const row = (await rows(user, ITEMS)).find(({ id }) => id === item.id)
    if (!row) throw new Error('no item')
    return row
}

const versionsOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, 'drive/versions'))
        .filter(row => row.item === item.id)
        .sort((a, b) => Number(a.number) - Number(b.number))

/** One version for each text, and the last text is the content of now. */
async function history(owner: SignedInClient, ...texts: string[]) {
    const item = await document(owner, texts[0] ?? '')
    for (const text of texts.slice(1)) {
        await callAs(owner, 'drive.replaceFile', { item: item.id, file: await upload(owner, text) })
    }
    await callAs(owner, 'drive.snapshot', { item: item.id })
    return { item, ids: (await versionsOf(owner, item)).map(({ id }) => String(id)) }
}

const ask = async (user: SignedInClient, path: string) => {
    const response = await user.fetch(`/api/drive/versions/${path}`)
    return { status: response.status, headers: response.headers, text: await response.text() }
}

const notFound = {
    status: 404,
    text: JSON.stringify({
        error: { code: 'not_found', message: 'This preview does not exist.' },
    }),
}

/** A file item with a version "First" of its content, and an editor with a share. */
async function shared() {
    const owner = await member()
    const editor = await member()
    const item = await document(owner, 'one')
    const grant = await share(owner, item, { user: editor.id, role: 'editor' })
    await callAs(owner, 'drive.snapshot', { item: item.id, label: 'First' })
    const [first] = await versionsOf(owner, item)
    return { owner, editor, item, grant: String(grant.id), version: String(first?.id) }
}

const textsOf = async (user: SignedInClient, item: { id: string }) =>
    Promise.all((await versionsOf(user, item)).map(({ file }) => textOfFile(user, file)))

const textNow = async (user: SignedInClient, item: { id: string }) =>
    textOfFile(user, (await itemNow(user, item)).file)

// The functions of drive, as `drive.*` runs them, but with a limit or a write that the test chooses
const callWith = async (user: SignedInClient, call: string, input: Row, options: Row = {}) =>
    (await callAs(user, 'drivestub.call', { call, input, ...options })) as { puts: number }

const inputsOf = async (user: SignedInClient, item: { id: string }, version: string) => [
    ['replaceFile', { item: item.id, file: await upload(user, 'two') }] as const,
    ['snapshot', { item: item.id }] as const,
    ['restoreVersion', { item: item.id, version }] as const,
]

describe('a version while other things happen', () => {
    test('copies at the limit are made, and over it nothing is copied', async () => {
        const { owner, item, version } = await shared()
        // A restore copies the content of now and the old content two times: 9 bytes
        const inputs = await inputsOf(owner, item, version)
        const limits = [2, 2, 8]
        const before = (await itemNow(owner, item)).file

        for (const [index, [call, input]] of inputs.entries()) {
            await expect(
                callWith(owner, call, input, { copyBytesAtMost: limits[index] })
            ).rejects.toMatchObject({ reason: 'file_too_large_to_keep' })
        }
        expect((await itemNow(owner, item)).file).toBe(before)
        expect(await textsOf(owner, item)).toEqual(['one'])

        const restore = { item: item.id, version }
        const atLimit = await callWith(owner, 'restoreVersion', restore, { copyBytesAtMost: 9 })
        expect(atLimit.puts).toBe(3)
        const keep = { item: item.id, source: 'auto' }
        expect(await callAs(owner, 'drivestub.keep', { ...keep, copyBytesAtMost: 2 })).toEqual({
            skipped: 'same_file',
        })
    })

    test('a write between the copy and the transaction makes the copy run again', async () => {
        const replaced = await shared()
        const between = { during: { write: 'between' } }
        const file = await upload(replaced.owner, 'two')

        const first = await callWith(
            replaced.owner,
            'replaceFile',
            { item: replaced.item.id, file },
            between
        )

        expect(first.puts).toBe(2)
        expect(await textNow(replaced.owner, replaced.item)).toBe('two')
        expect(await textsOf(replaced.owner, replaced.item)).toEqual(['one', 'between'])

        const restored = await shared()
        const input = { item: restored.item.id, version: restored.version }

        const second = await callWith(restored.owner, 'restoreVersion', input, between)

        // Three copies in each of the two tries
        expect(second.puts).toBe(6)
        expect(await textNow(restored.owner, restored.item)).toBe('one')
        expect(await textsOf(restored.owner, restored.item)).toEqual(['one', 'between', 'one'])
    })

    test('a file that changes at each try gives write_conflict', async () => {
        const { owner, item, version } = await shared()
        const always = { during: { write: 'between', always: true } }

        for (const [call, input] of await inputsOf(owner, item, version)) {
            await expect(callWith(owner, call, input, always)).rejects.toMatchObject({
                reason: 'write_conflict',
            })
        }
        expect(await textNow(owner, item)).toBe('between')
        expect(await textsOf(owner, item)).toEqual(['one'])
    })

    test('a right that ends during the copy gives no_such_item', async () => {
        for (const index of [0, 1, 2]) {
            const { owner, editor, item, grant, version } = await shared()
            const [call, input] = (await inputsOf(editor, item, version))[index] ?? []
            const before = (await itemNow(owner, item)).file

            await expect(
                callWith(editor, String(call), input as Row, { during: { endShare: grant } })
            ).rejects.toMatchObject({ reason: 'no_such_item' })

            expect((await itemNow(owner, item)).file).toBe(before)
            expect(await textsOf(owner, item)).toEqual(['one'])
        }
    })

    test('with no room, a peer skips the version', async () => {
        const owner = await member()
        const item = await document(owner, 'one')
        const limit = { id: newId(), app: 'core', name: 'storage_limit_bytes' }
        await insert(manager, 'core/settings', { ...limit, value: 2 })
        try {
            expect(
                await callAs(owner, 'drivestub.keep', { item: item.id, source: 'auto' })
            ).toEqual({ skipped: 'no_room' })
        } finally {
            await update(manager, 'core/settings', limit.id, { value: 0 })
        }
        expect(await versionsOf(owner, item)).toEqual([])
    })
})

const DAY = 24 * 60 * 60 * 1000
const THEN = Date.parse('2030-06-15T12:00:00Z')
const OLD = Date.parse('2030-05-01T12:00:00Z')

/** Two old automatic versions of one day: the first goes, and the second stays. */
async function twoOld(owner: SignedInClient) {
    const item = await document(owner, 'one')
    const ids = [newId(), newId()] as const
    for (const [index, id] of ids.entries()) {
        await server.records.create('drive/versions', {
            id,
            item: item.id,
            number: index + 1,
            file: await upload(owner, `v${index}`),
            size: 2,
            source: 'auto',
            owner: owner.id,
            created_at: OLD + index * 1000,
            editors: [{ name: id }],
        })
    }
    return { item, ids }
}

/** A run of the retention in a job of the stub, and what it answered. */
async function thin(owner: SignedInClient, item: { id: string }, values: Row) {
    await callAs(owner, 'drivestub.thin', { report: item.id, now: THEN, ...values })
    await server.jobs.idle()
    const { description } = await itemNow(owner, item)
    return JSON.parse(String(description)) as { next: string | null; failed: string[] }
}

const idsOf = async (owner: SignedInClient, item: { id: string }) =>
    (await versionsOf(owner, item)).map(row => row.id)

describe('a run of the retention', () => {
    test('a label that comes during the run saves the version', async () => {
        const owner = await member()
        const after = newId()
        const { item, ids } = await twoOld(owner)

        expect(await thin(owner, item, { after, label: ids[0] })).toMatchObject({ next: null })

        expect(await idsOf(owner, item)).toEqual(ids)
        // The version stays, so its editors do not move
        const [, second] = await versionsOf(owner, item)
        expect(second?.editors).toEqual([{ name: ids[1] }])
    })

    test('a run that stops goes on the next day', async () => {
        const owner = await member()
        const after = newId()
        const a = await twoOld(owner)
        const b = await twoOld(owner)

        const stopped = await thin(owner, a.item, { after, stop: true })

        expect(stopped.next).toBe(a.ids[0])
        expect(await idsOf(owner, a.item)).toEqual([a.ids[1]])
        expect(await idsOf(owner, b.item)).toEqual(b.ids)
        // A day later, from the start: nothing is lost when the next job never came
        await thin(owner, a.item, { after, now: THEN + DAY })
        expect(await idsOf(owner, b.item)).toEqual([b.ids[1]])
        const [kept] = await versionsOf(owner, b.item)
        expect(kept?.editors).toEqual([{ name: b.ids[1] }, { name: b.ids[0] }])
    })

    test('an item that fails does not stop the others', async () => {
        const owner = await member()
        const after = newId()
        const a = await twoOld(owner)
        const b = await twoOld(owner)

        const run = await thin(owner, a.item, { after, failFirst: true })

        expect(run.failed).toEqual([a.item.id])
        expect(await idsOf(owner, a.item)).toEqual(a.ids)
        expect(await idsOf(owner, b.item)).toEqual([b.ids[1]])
    })
})

// Drive loads before the stub, so each test here also shows that drive sees a kind of a package that loads after it
describe('the kinds of documents of a peer', () => {
    test('a package gives a kind, and drive makes a new document with it', async () => {
        const owner = await member()
        const folder = await make(owner, { is_folder: true })
        const args = { type: TYPE, name: 'Plan', parent: folder.id }

        const { item } = await callAs(owner, 'drive.newDocument', args)

        const made = await itemNow(owner, { id: String(item) })
        expect(made).toMatchObject({
            name: 'Plan',
            parent: folder.id,
            owner: owner.id,
            created_by: owner.id,
            is_folder: false,
            mime_type: TYPE,
            size: 6,
        })
        expect(await textOfFile(owner, made.file)).toBe('# Plan')
        const top = await callAs(owner, 'drive.newDocument', { type: TYPE, name: 'Top' })
        expect((await itemNow(owner, { id: String(top.item) })).parent).toBeFalsy()
    })

    test('a kind gives the words of its document', async () => {
        const owner = await member()
        const { item } = await callAs(owner, 'drive.newDocument', { type: TYPE, name: 'Words' })
        await server.jobs.idle()
        const text = (await rows(owner, 'drive/item_texts')).find(row => row.item === item)
        expect(text?.body).toBe('from the kind: # Words')
    })

    test('a new document needs the right to write the folder', async () => {
        const owner = await member()
        const viewer = await member()
        const stranger = await member()
        const folder = await make(owner, { is_folder: true })
        await share(owner, folder, { user: viewer.id })
        const noFolder = { code: 'rejected', reason: 'no_such_folder' }
        const into = (parent: string) => ({ type: TYPE, name: 'No', parent })

        for (const user of [viewer, stranger]) {
            await expect(callAs(user, 'drive.newDocument', into(folder.id))).rejects.toMatchObject(
                noFolder
            )
        }
        // The kind of `broken` fails, so this answer shows that the folder is checked before the kind makes a file
        await expect(
            callAs(stranger, 'drive.newDocument', { ...into(folder.id), name: 'broken' })
        ).rejects.toMatchObject(noFolder)
        await expect(callAs(stranger, 'drive.newDocument', into(newId()))).rejects.toMatchObject(
            noFolder
        )
        expect((await rows(owner, ITEMS)).filter(row => row.parent === folder.id)).toEqual([])
        await expect(
            callAs(owner, 'drive.newDocument', { type: 'text/plain', name: 'No' })
        ).rejects.toMatchObject({ reason: 'no_document_kind' })
        await expect(
            callAs(owner, 'drive.newDocument', { type: TYPE, name: 'broken' })
        ).rejects.toMatchObject({ reason: 'document_not_made' })
    })

    test('a version shows with the render of its kind', async () => {
        const owner = await member()
        const viewer = await member()
        const { item, ids } = await history(owner, 'one <two>')
        await share(owner, item, { user: viewer.id })

        const answer = await ask(viewer, `render?version=${ids[0]}`)

        expect(answer).toMatchObject({ status: 200, text: '<p>one &lt;two&gt;</p>' })
        expect(Object.fromEntries(answer.headers)).toMatchObject({
            'content-type': 'text/html; charset=utf-8',
            'content-security-policy': 'sandbox',
            'x-content-type-options': 'nosniff',
            'cache-control': 'private, no-store',
            'referrer-policy': 'no-referrer',
            'cross-origin-resource-policy': 'same-origin',
        })
    })

    test('a compare takes the version before when none is named', async () => {
        const owner = await member()
        const { item, ids } = await history(owner, 'one', 'two', 'three')
        const [first, second, third] = ids
        const html = async (query: string) => (await ask(owner, `compare?${query}`)).text

        expect(await html(`version=${third}`)).toBe('<del>two</del><ins>three</ins>')
        expect(await html(`version=${first}`)).toBe('<del></del><ins>one</ins>')
        // The older one is first, in each order of the two
        expect(await html(`version=${third}&with=${first}`)).toBe('<del>one</del><ins>three</ins>')
        expect(await html(`version=${first}&with=${third}`)).toBe('<del>one</del><ins>three</ins>')
        const next = await upload(owner, 'four')
        await callAs(owner, 'drive.replaceFile', { item: item.id, file: next })
        expect(await html(`version=${second}&with=current`)).toBe('<del>two</del><ins>four</ins>')
    })

    test('a compare with a content of another type is unsupported', async () => {
        const owner = await member()
        const { item, ids } = await history(owner, 'one')
        const file = await upload(owner, 'plain now', 'text/plain')
        await callAs(owner, 'drive.replaceFile', { item: item.id, file })
        const [, plain] = await versionsOf(owner, item)
        await callAs(owner, 'drive.snapshot', { item: item.id })
        const other = (await versionsOf(owner, item)).at(-1)
        expect(plain?.mime_type).toBe(TYPE)

        for (const wanted of ['current', String(other?.id)]) {
            const answer = await ask(owner, `compare?version=${ids[0]}&with=${wanted}`)
            expect(answer.status).toBe(422)
            expect(JSON.parse(answer.text)).toEqual({
                error: {
                    code: 'compare_unsupported',
                    message: 'The file type changed, so these two cannot be compared.',
                },
            })
        }
    })

    test('a stranger gets 404 for a render', async () => {
        const owner = await member()
        const stranger = await member()
        const hidden = await member()
        const { item, ids } = await history(owner, 'one')
        const other = await history(owner, 'other')
        const plain = await document(owner, 'plain', 'text/plain')
        await callAs(owner, 'drive.snapshot', { item: plain.id })
        const [noKind] = await versionsOf(owner, plain)
        await share(owner, item, { user: hidden.id })
        for (const row of await rows(owner, 'drive/access')) {
            if (row.item === item.id) {
                await server.records.update('drive/access', String(row.id), { hidden: true })
            }
        }

        for (const path of ['render', 'compare']) {
            for (const user of [stranger, hidden]) {
                expect(await ask(user, `${path}?version=${ids[0]}`)).toMatchObject(notFound)
            }
            expect(await ask(owner, `${path}?version=${newId()}`)).toMatchObject(notFound)
            expect(await ask(owner, `${path}?version=${noKind?.id}`)).toMatchObject(notFound)
            expect(await ask(owner, path)).toMatchObject(notFound)
        }
        for (const wanted of [other.ids[0], newId()]) {
            const query = `compare?version=${ids[0]}&with=${wanted}`
            expect(await ask(owner, query)).toMatchObject(notFound)
        }
    })

    test('a fragment that is too large or that fails gives a message', async () => {
        const owner = await member()
        const answerOf = async (text: string, path: string) => {
            const { ids } = await history(owner, text)
            const { status, text: body } = await ask(owner, `${path}?version=${ids[0]}`)
            return { status, code: (JSON.parse(body) as { error: { code: string } }).error.code }
        }

        for (const path of ['render', 'compare']) {
            expect(await answerOf('large', path)).toEqual({
                status: 422,
                code: 'preview_too_large',
            })
            expect(await answerOf('boom', path)).toEqual({ status: 500, code: 'preview_failed' })
        }
        expect(await answerOf('binary', 'compare')).toEqual({
            status: 422,
            code: 'compare_unsupported',
        })
    })
})

test('the log of changes has no token of a link', async () => {
    const alice = await member()
    const item = await make(alice)
    await alice.connection.call(
        'drive.invite' as never,
        { item: item.id, emails: ['far@example.test'], role: 'viewer' } as never
    )
    await server.jobs.idle()
    const [link] = (await rows(alice, 'drive/share_links')).filter(row => row.item === item.id)
    const token = String(link?.token)
    expect(token).toHaveLength(64)
    for (const change of ['update', 'delete']) {
        const ask = { id: link?.id, change }
        await alice.connection.call('drivestub.link' as never, ask as never)
    }

    const entries = (await rows(manager, 'core/audit_logs')).filter(
        row => row.resource_id === link?.id
    )
    expect(entries.map(row => row.verb).sort()).toEqual(['created', 'deleted', 'updated'])
    expect(JSON.stringify(entries)).not.toContain(token)
})

describe('the jobs of a file', () => {
    const fileItem = async (owner: SignedInClient, text: string) => {
        const answer = await owner.fetch('/api/files', {
            method: 'POST',
            headers: { 'content-type': 'text/plain' },
            body: text,
        })
        const { id: file } = (await answer.json()) as { id: string }
        return make(owner, { mime_type: 'text/plain', file })
    }

    test('a second run reads nothing', async () => {
        const owner = await member()
        const item = await fileItem(owner, 'read one time')
        await server.jobs.idle()
        const textNow = async () =>
            (await rows(owner, 'drive/item_texts')).find(row => row.item === item.id)
        await server.records.update('drive/item_texts', String((await textNow())?.id), {
            body: 'as it was left',
        })

        await owner.connection.call('drivestub.read' as never, [item.id] as never)
        await server.jobs.idle()

        expect((await textNow())?.body).toBe('as it was left')
    })

    test('the file of an export goes after one day', async () => {
        const owner = await member()
        const item = await fileItem(owner, 'hello')
        const answer = await owner.fetch('/api/drive/export', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ item: item.id, to: 'pdf' }),
        })
        const { file } = (await answer.json()) as { file: string }
        const isStored = () =>
            owner.connection.call('drivestub.isStored' as never, file as never) as Promise<unknown>
        expect(await isStored()).toBe(true)

        await server.clock.advance(86_400_000 + 1)
        await server.jobs.idle()

        expect(await isStored()).toBe(false)
    })

    const textRow = async (user: SignedInClient, item: { id: string }) =>
        (await rows(user, 'drive/item_texts')).find(row => row.item === item.id)

    const readJobs = async () =>
        (await server.jobs.list()).jobs.filter(job => job.name === 'drive.read-file')

    test('a kind whose text throws gives empty words after 2 tries', async () => {
        const owner = await member()
        const file = await upload(owner, 'boom', 'text/plain')
        const item = await make(owner, { mime_type: TYPE, file })
        await server.jobs.idle()
        expect(await textRow(owner, item)).toBeUndefined()

        await server.jobs.drain({ withinMs: 60 * 60 * 1000 })

        expect(await textRow(owner, item)).toMatchObject({ body: '', file })
        expect(await readJobs()).toEqual([])
    })
})

describe('a run that cannot finish', () => {
    let quick: TestServer
    let quickClients: ReturnType<typeof testClients>
    const quickData = mkdtempSync(join(tmpdir(), 'drive-peer-quick-'))

    beforeAll(async () => {
        const binary = process.env.FERROBASE_BIN ?? resolve(root, '../ferrobase/ferrobase')
        // A call then ends after 3 s, so the test does not wait for the 30 s of each try
        const settings = { 'serverCode.callLimitMs': '1000' }
        // The server makes its data directory below it, for `holdTextJobs`
        vi.stubEnv('TMPDIR', quickData)
        quick = await startServer({ app: app.dir, env: 'test', binary, settings }).finally(() =>
            vi.unstubAllEnvs()
        )
        quickClients = testClients(quick)
    })

    afterAll(async () => {
        quickClients?.close()
        await quick?.stop()
        rmSync(quickData, { recursive: true, force: true })
    })

    /** Each job of the words that a write makes from now on waits for 10 minutes of the server's clock. */
    function holdTextJobs() {
        const [path] = globSync('*/db/data.sqlite', { cwd: quickData })
        const database = new DatabaseSync(join(quickData, String(path)))
        try {
            database.exec('PRAGMA busy_timeout = 20000')
            database.exec(`CREATE TRIGGER held_text_jobs AFTER INSERT ON _jobs WHEN NEW.name = 'drive.read-file'
                BEGIN UPDATE _jobs SET run_at = run_at + 600000 WHERE id = NEW.id; END`)
        } finally {
            database.close()
        }
    }

    test('a text that does not end gives empty words after 2 tries', async () => {
        const owner = await quickClients.signIn('member')
        const file = await upload(owner, 'hang', 'text/plain')
        const item = await make(owner, { mime_type: TYPE, file })

        await quick.jobs.drain({ withinMs: 60 * 60 * 1000 })

        const text = (await rows(owner, 'drive/item_texts')).find(row => row.item === item.id)
        expect(text).toMatchObject({ body: '', file })
    }, 60_000)

    test('the write of a new file takes the old words and picture away', async () => {
        const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        const owner = await quickClients.signIn('member')
        const answer = await owner.fetch('/api/files', {
            method: 'POST',
            headers: { 'content-type': DOCX },
            body: readFileSync(join(drive, 'seed-assets/sample.docx')),
        })
        const { id: docx } = (await answer.json()) as { id: string }
        const item = await make(owner, { mime_type: DOCX, file: docx })
        const textNow = async () =>
            (await rows(owner, 'drive/item_texts')).find(row => row.item === item.id)
        await quick.jobs.idle()
        expect((await itemNow(owner, item)).preview).toBeTruthy()
        // The job of the new words waits for a time that only `drain` reaches, so the next reads see the write alone
        holdTextJobs()

        const file = await upload(owner, 'new words', 'text/plain')
        await callAs(owner, 'drive.replaceFile', { item: item.id, file })

        expect(await textNow()).toBeUndefined()
        expect((await itemNow(owner, item)).preview).toBeFalsy()
        await quick.jobs.drain({ withinMs: 60 * 60 * 1000 })
        expect(await textNow()).toMatchObject({ body: 'new words', file })
    }, 60_000)
})
