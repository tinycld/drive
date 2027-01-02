// A file stays with its owner: no client deletes an item, a move keeps the right of the owner, and the owner of a tree
// keeps the right on all that is below it
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import { type Auth, createAuth, memoryStorage } from '@ferrobase/client/auth'
import {
    denied,
    insert,
    remove,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    unseen,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { forceName, hiddenFaults } from '../tests/hidden-rows'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const ACCESS = 'drive/access'
const VERSIONS = 'drive/versions'
const TEXTS = 'drive/item_texts'
const STATES = 'drive/item_state'

const refused = (reason: string) => ({ code: 'rejected', reason })
const noFolder = refused('no_such_folder')

const temporary = mkdtempSync(join(tmpdir(), 'drive-tree-'))
let server: TestServer
let clients: ReturnType<typeof testClients>
let admin: Auth['admin']

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    server = await startCoreServer().finally(() => vi.unstubAllEnvs())
    clients = testClients(server)
    const auth = createAuth({
        url: server.url,
        storage: memoryStorage(),
        plainStorage: memoryStorage(),
    })
    await auth.signIn('admin@tinycld.org', 'AdminPass1234!')
    await auth.reauth({ password: 'AdminPass1234!' })
    admin = auth.admin
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
    rmSync(temporary, { recursive: true, force: true })
})

/** For each group of move tests: the rows agree with the tree after each one. */
async function rowsAgree() {
    await server.jobs.idle()
    expect(hiddenFaults(temporary)).toEqual([])
}

const member = () => clients.signIn('member')

const itemOf = (owner: { id: string }, values: Row = {}) => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})
const make = (user: SignedInClient, values: Row = {}) => insert(user, ITEMS, itemOf(user, values))
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    make(user, { is_folder: true, ...values })

const share = (
    owner: SignedInClient,
    item: { id: string },
    user: { id: string },
    role = 'editor'
) => insert(owner, SHARES, { id: newId(), item: item.id, user: user.id, role })

const ids = async (user: SignedInClient, address = ITEMS) =>
    (await rows(user, address)).map(row => row.id)

const ofItem = async (user: SignedInClient, address: string, item: { id: string }) =>
    (await rows(user, address)).filter(row => row.item === item.id)

const parentOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, ITEMS)).find(row => row.id === item.id)?.parent

/** Alice has the folder P, Bob edits it, and `file` is a file of Alice in P. */
async function sharedFolder() {
    const alice = await member()
    const bob = await member()
    const folder = await makeFolder(alice)
    const grant = await share(alice, folder, bob)
    const file = await make(alice, { parent: folder.id })
    return { alice, bob, folder, grant, file }
}

describe('no client deletes an item', () => {
    test('not the owner, not an editor and not the owner of the tree', async () => {
        const { alice, bob, folder, file } = await sharedFolder()
        const ofBob = await make(bob, { parent: folder.id })
        for (const [user, item] of [
            [alice, file],
            [alice, folder],
            [alice, ofBob],
            [bob, file],
            [bob, ofBob],
        ] as const) {
            await expect(remove(user, ITEMS, item.id)).rejects.toMatchObject(denied)
        }
        expect(await ids(alice)).toEqual(expect.arrayContaining([file.id, folder.id, ofBob.id]))
    })
})

describe('a move by a person who is not the owner', () => {
    afterEach(rowsAgree)

    test('an editor moves a file neither to an own folder nor to the root', async () => {
        const { alice, bob, folder, file } = await sharedFolder()
        const own = await makeFolder(bob)
        for (const parent of [own.id, null]) {
            await expect(update(bob, ITEMS, file.id, { parent })).rejects.toMatchObject(noFolder)
        }
        expect(await parentOf(alice, file)).toBe(folder.id)
    })

    test('a new own folder and the move in one write are refused', async () => {
        const { alice, bob, folder, file } = await sharedFolder()
        const own = itemOf(bob, { is_folder: true })
        const write = bob.connection.write([
            { op: 'insert', collection: ITEMS, row: own },
            { op: 'update', collection: ITEMS, id: file.id, set: { parent: own.id } },
        ])
        await expect(write).rejects.toMatchObject(noFolder)
        expect(await parentOf(alice, file)).toBe(folder.id)
        expect(await ids(bob)).not.toContain(own.id)
    })

    test('an editor moves a file inside the shared folder', async () => {
        const { alice, bob, folder, file } = await sharedFolder()
        const inner = await makeFolder(bob, { parent: folder.id })
        await update(bob, ITEMS, file.id, { parent: inner.id })
        expect(await parentOf(alice, file)).toBe(inner.id)
    })

    test('a new folder in the shared folder and the move go in one write', async () => {
        const { alice, bob, folder, file } = await sharedFolder()
        const inner = itemOf(bob, { is_folder: true, parent: folder.id })
        await bob.connection.write([
            { op: 'insert', collection: ITEMS, row: inner },
            { op: 'update', collection: ITEMS, id: file.id, set: { parent: inner.id } },
        ])
        expect(await parentOf(alice, file)).toBe(inner.id)
    })

    test('the owner moves the file to the root', async () => {
        const { alice, file } = await sharedFolder()
        await update(alice, ITEMS, file.id, { parent: null })
        expect(await parentOf(alice, file)).toBeNull()
    })
})

const moveOf = (item: { id: string }, parent: string | null) => ({
    op: 'update' as const,
    collection: ITEMS,
    id: item.id,
    set: { parent },
})

/** The owner of `mine` shares it with the owner of the folder, who is then "a person with a right" on it. */
async function attack() {
    const alice = await member()
    const mallory = await member()
    const folder = await makeFolder(alice)
    const grant = await share(alice, folder, mallory)
    const mine = itemOf(mallory, { is_folder: true })
    const back = { id: newId(), item: mine.id, user: alice.id, role: 'viewer' }
    return { alice, mallory, folder, grant, mine, back }
}

describe('a move that takes a folder from the owner of the tree', () => {
    afterEach(rowsAgree)

    test('is refused, also when that person has a right on the new parent', async () => {
        const { alice, mallory, folder, grant, mine, back } = await attack()
        await insert(mallory, ITEMS, mine)
        await insert(mallory, SHARES, back)
        await expect(update(mallory, ITEMS, folder.id, { parent: mine.id })).rejects.toMatchObject(
            noFolder
        )
        expect(await parentOf(alice, folder)).toBeNull()

        const later = await make(alice, { parent: folder.id })
        const held = await ofItem(alice, ACCESS, later)
        expect(held.filter(row => row.role === 'owner')).toEqual([])
        await remove(alice, SHARES, grant.id)
        expect(await ids(mallory)).not.toContain(later.id)
    })

    test('is refused as one write', async () => {
        const { alice, mallory, folder, mine, back } = await attack()
        const write = mallory.connection.write([
            { op: 'insert', collection: ITEMS, row: mine },
            { op: 'insert', collection: SHARES, row: back },
            moveOf(folder, mine.id),
        ])
        await expect(write).rejects.toMatchObject(noFolder)
        expect(await parentOf(alice, folder)).toBeNull()
    })

    test('the owner of the tree moves the file of another person to an own folder', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const ofBob = await make(bob, { parent: folder.id })
        const other = await makeFolder(alice)
        await update(alice, ITEMS, ofBob.id, { parent: other.id })
        expect(await parentOf(alice, ofBob)).toBe(other.id)
    })
})

const hasOthers = refused('folder_has_others_items')

describe('a folder that leaves its tree with its owner', () => {
    afterEach(rowsAgree)

    test('goes with the items of its owner only', async () => {
        const { bob, folder } = await sharedFolder()
        const ofBob = await makeFolder(bob, { parent: folder.id })
        await make(bob, { parent: ofBob.id })
        await update(bob, ITEMS, ofBob.id, { parent: null })
        expect(await parentOf(bob, ofBob)).toBeNull()
    })

    test('does not take the file of another person with it', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const deeper = await makeFolder(bob, { parent: ofBob.id })
        await make(alice, { parent: deeper.id })
        const elsewhere = await makeFolder(bob)
        for (const parent of [null, elsewhere.id]) {
            await expect(update(bob, ITEMS, ofBob.id, { parent })).rejects.toMatchObject(hasOthers)
        }
        expect(await parentOf(bob, ofBob)).toBe(folder.id)

        // Inside the same tree it moves
        const inside = await makeFolder(alice, { parent: folder.id })
        await update(bob, ITEMS, ofBob.id, { parent: inside.id })
    })

    // Bob has the folder `outer` in the tree of Alice, `inner` in it, and a file of Alice in `inner`
    test.each([
        ['the inner folder first', true],
        ['the outer folder first', false],
    ])('does not take it with two moves of one write, %s', async (_name, innerFirst) => {
        const { alice, bob, folder } = await sharedFolder()
        const outer = await makeFolder(bob, { parent: folder.id })
        const inner = await makeFolder(bob, { parent: outer.id })
        await make(alice, { parent: inner.id })
        const mine = await makeFolder(bob)
        const moves = [moveOf(inner, mine.id), moveOf(outer, null)]
        const write = bob.connection.write(innerFirst ? moves : moves.reverse())
        await expect(write).rejects.toMatchObject(hasOthers)
        expect(await parentOf(bob, inner)).toBe(outer.id)
        expect(await parentOf(bob, outer)).toBe(folder.id)
    })

    // Alice is the owner of the tree, so the question starts at the rows that say so
    test('the owner of the tree keeps a folder with a file of another person, at any depth', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const outer = await makeFolder(alice, { parent: folder.id })
        const deeper = await makeFolder(alice, { parent: outer.id })
        const ofBob = await make(bob, { parent: deeper.id })
        const elsewhere = await makeFolder(bob)
        await insert(bob, SHARES, {
            id: newId(),
            item: elsewhere.id,
            user: alice.id,
            role: 'editor',
        })
        await expect(
            update(alice, ITEMS, outer.id, { parent: elsewhere.id })
        ).rejects.toMatchObject(hasOthers)
        await update(bob, ITEMS, ofBob.id, { parent: folder.id })
        await update(alice, ITEMS, outer.id, { parent: elsewhere.id })
    })

    test('a file that another person attached to a document does not hold the folder', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const outer = await makeFolder(alice, { parent: folder.id })
        const document = await make(alice, { parent: outer.id })
        await make(bob, { attached_to: document.id })
        const elsewhere = await makeFolder(bob)
        await insert(bob, SHARES, {
            id: newId(),
            item: elsewhere.id,
            user: alice.id,
            role: 'editor',
        })
        await update(alice, ITEMS, outer.id, { parent: elsewhere.id })
    })

    test('an own item goes into a folder of another person that the owner can write', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const own = await makeFolder(bob)
        await make(bob, { parent: own.id })
        await update(bob, ITEMS, own.id, { parent: folder.id })
        expect(await parentOf(bob, own)).toBe(folder.id)
        expect(await ids(alice)).toContain(folder.id)
    })
})

const cycle = refused('folder_cycle')

describe('a folder does not go into itself', () => {
    afterEach(rowsAgree)

    /** A chain of folders of Alice, the top first. Bob edits the top one. */
    async function chain() {
        const { alice, bob, folder } = await sharedFolder()
        const top = await makeFolder(alice, { parent: folder.id })
        const child = await makeFolder(alice, { parent: top.id })
        const second = await makeFolder(alice, { parent: child.id })
        const third = await makeFolder(alice, { parent: second.id })
        return { alice, bob, folder, top, child, third }
    }

    test('not into itself, a child or a folder three levels below', async () => {
        const { alice, bob, folder, top, child, third } = await chain()
        for (const user of [alice, bob]) {
            for (const parent of [top.id, child.id, third.id]) {
                await expect(update(user, ITEMS, top.id, { parent })).rejects.toMatchObject(cycle)
            }
        }
        expect(await parentOf(alice, top)).toBe(folder.id)
    })

    test('not with full authority', async () => {
        const { alice, folder, top, third } = await chain()
        await expect(server.records.update(ITEMS, top.id, { parent: third.id })).rejects.toThrow(
            // This answer has the text of the refusal, not its code
            'You cannot move a folder into itself'
        )
        expect(await parentOf(alice, top)).toBe(folder.id)
    })

    test.each([
        ['the first folder first', false],
        ['the second folder first', true],
    ])('not with two moves of one write, %s', async (_name, isReversed) => {
        const owner = await member()
        const a = await makeFolder(owner)
        const b = await makeFolder(owner)
        const moves = [moveOf(a, b.id), moveOf(b, a.id)]
        const write = owner.connection.write(isReversed ? moves.reverse() : moves)
        await expect(write).rejects.toMatchObject(cycle)
        expect(await parentOf(owner, a)).toBeNull()
        expect(await parentOf(owner, b)).toBeNull()
    })
})

describe('the owner of the tree', () => {
    test('after the end of the share, the editor reaches only the own items', async () => {
        const { alice, bob, folder, grant } = await sharedFolder()
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const deeper = await makeFolder(bob, { parent: ofBob.id })
        const early = await make(alice, { parent: deeper.id })
        expect(await ids(bob)).toContain(early.id)

        await remove(alice, SHARES, grant.id)
        const late = await make(alice, { parent: ofBob.id })

        for (const item of [early, late]) {
            expect(await ids(bob)).not.toContain(item.id)
            await expect(update(bob, ITEMS, item.id, { name: 'No' })).rejects.toMatchObject(unseen)
        }
        expect(await ids(bob)).toEqual(expect.arrayContaining([ofBob.id, deeper.id]))
        await expect(make(bob, { parent: folder.id })).rejects.toMatchObject(noFolder)

        // The owner of the tree keeps the right on all below it, also on what the editor makes now
        const after = await make(bob, { parent: deeper.id })
        expect(await ids(alice)).toEqual(expect.arrayContaining([ofBob.id, deeper.id, after.id]))
        await update(alice, ITEMS, after.id, { name: 'By the owner of the tree' })
    })

    test('the owner of a folder in the middle gets no owner row', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const inner = await make(alice, { parent: ofBob.id })
        const held = await ofItem(alice, ACCESS, inner)
        expect(held.filter(row => row.role === 'owner')).toEqual([])
    })

    test('reads, changes and ends a share below the own folder', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const carol = await member()
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const grant = await share(bob, ofBob, carol)
        expect(await ids(alice, SHARES)).toContain(grant.id)
        await update(alice, SHARES, grant.id, { role: 'viewer' })
        await expect(update(carol, ITEMS, ofBob.id, { name: 'No' })).rejects.toMatchObject(denied)
        await expect(share(alice, ofBob, await member())).rejects.toMatchObject(denied)
        await remove(alice, SHARES, grant.id)
        expect(await ids(carol)).not.toContain(ofBob.id)
    })

    test('another editor of the folder does not reach that share', async () => {
        const { alice, bob, folder } = await sharedFolder()
        const dan = await member()
        await share(alice, folder, dan)
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const grant = await share(bob, ofBob, await member())
        expect(await ids(dan, SHARES)).not.toContain(grant.id)
        await expect(remove(dan, SHARES, grant.id)).rejects.toMatchObject(unseen)
    })
})

describe('the depth of a tree', () => {
    test('a folder below 256 folders is refused', async () => {
        const owner = await member()
        let parent: string | null = null
        for (let depth = 0; depth < 257; depth += 1) {
            const folder: { id: string } = await makeFolder(owner, { parent })
            parent = folder.id
        }
        await expect(makeFolder(owner, { parent })).rejects.toMatchObject(
            refused('folder_too_deep')
        )
    })
})

describe('a folder and a file', () => {
    test('an item does not change between the two', async () => {
        const owner = await member()
        const folder = await makeFolder(owner)
        const file = await make(owner)
        for (const [item, isFolder] of [
            [folder, false],
            [file, true],
        ] as const) {
            await expect(
                update(owner, ITEMS, item.id, { is_folder: isFolder })
            ).rejects.toMatchObject(refused('field_fixed'))
        }
    })

    test('a folder has no file', async () => {
        const owner = await member()
        const answer = await owner.fetch('/api/files', {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
            body: 'bytes',
        })
        const { id: file } = (await answer.json()) as { id: string }
        await expect(makeFolder(owner, { file })).rejects.toMatchObject(refused('folder_with_file'))
        const folder = await makeFolder(owner)
        // No client changes a file after the create, of a folder too
        await expect(update(owner, ITEMS, folder.id, { file })).rejects.toMatchObject(
            refused('field_fixed')
        )
    })
})

describe('a hidden row of access', () => {
    test('gives nothing, and the owner of the item still reads', async () => {
        const owner = await member()
        const person = await member()
        const inGroup = await member()
        const item = await make(owner)
        const manager = await clients.signIn('owner')
        const group = await insert(manager, 'user_groups', {
            id: newId(),
            name: `Crew ${newId()}`,
        })
        const seat = { id: newId(), group_id: group.id, user: inGroup.id }
        await insert(manager, 'group_members', seat)
        await share(owner, item, person)
        await insert(owner, SHARES, {
            id: newId(),
            item: item.id,
            group_id: group.id,
            role: 'editor',
        })
        await server.records.create(VERSIONS, {
            item: item.id,
            number: 1,
            file: await uploadText(owner),
            size: 1,
            source: 'user',
            owner: owner.id,
            created_at: 1,
        })
        await server.records.create(TEXTS, { item: item.id, body: 'words' })
        expect(await ids(person)).toContain(item.id)
        expect(await ids(inGroup)).toContain(item.id)

        for (const row of await ofItem(owner, ACCESS, item)) {
            await server.records.update(ACCESS, String(row.id), { hidden: true })
        }

        for (const user of [person, inGroup]) {
            expect(await ids(user)).not.toContain(item.id)
            expect(await ofItem(user, VERSIONS, item)).toEqual([])
            expect(await ofItem(user, TEXTS, item)).toEqual([])
            await expect(update(user, ITEMS, item.id, { name: 'No' })).rejects.toMatchObject(unseen)
            const state = { id: newId(), item: item.id, user: user.id, is_starred: true }
            await expect(insert(user, STATES, state)).rejects.toMatchObject(denied)
        }
        expect(await ids(owner)).toContain(item.id)
        expect(await ofItem(owner, VERSIONS, item)).toHaveLength(1)
    })
})

async function uploadText(user: SignedInClient): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-file-name': 'v.txt' },
        body: 'v',
    })
    return ((await answer.json()) as { id: string }).id
}

describe('a share with a person who cannot get one', () => {
    test('gives one answer for an unknown, a disabled and a deleted person', async () => {
        const owner = await member()
        const item = await make(owner)
        const disabled = await member()
        const deleted = await member()
        disabled.connection.close()
        deleted.connection.close()
        await admin.update(disabled.id, { disabled: true })
        await admin.remove(deleted.id, { transferTo: owner.id })
        await server.hooks.settled()
        const answers: unknown[] = []
        for (const id of [newId(), disabled.id, deleted.id]) {
            const answer = await share(owner, item, { id }).then(
                () => 'saved',
                ({ code, reason, message }) => ({ code, reason, message })
            )
            answers.push(answer)
        }
        const expected = {
            ...refused('share_disabled_user'),
            message: 'This person cannot get a share.',
        }
        expect(answers).toEqual([expected, expected, expected])
    })
})

describe('the names', () => {
    const nameOf = async (user: SignedInClient, item: { id: string }) =>
        (await rows(user, ITEMS)).find(row => row.id === item.id)?.name

    const namesAtOnce = async (user: SignedInClient, values: Row) => {
        const made = await Promise.all(
            [1, 2, 3].map(() => make(user, { name: 'a.txt', ...values }))
        )
        const names = await Promise.all(made.map(item => nameOf(user, item)))
        return names.sort()
    }
    const numbered = ['a (1).txt', 'a (2).txt', 'a.txt']

    test('creates at one time get different names, in a folder and in the root', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        expect(await namesAtOnce(alice, { parent: folder.id })).toEqual(numbered)
        expect(await namesAtOnce(alice, {})).toEqual(numbered)
        // The root has one name space for each owner
        const own = await make(bob, { name: 'a.txt' })
        expect(await nameOf(bob, own)).toBe('a.txt')
    })

    test('a rename and a move to a taken name get a number', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        await make(alice, { name: 'A.TXT', parent: folder.id })
        const other = await make(alice, { name: 'b.txt', parent: folder.id })
        await update(alice, ITEMS, other.id, { name: 'A.TXT' })
        expect(await nameOf(alice, other)).toBe('A (1).TXT')
        // A change of the case only is not a name that is taken
        await update(alice, ITEMS, other.id, { name: 'A (1).txt' })
        expect(await nameOf(alice, other)).toBe('A (1).txt')

        const moved = await make(alice, { name: 'A.TXT' })
        await update(alice, ITEMS, moved.id, { parent: folder.id })
        expect(await nameOf(alice, moved)).toBe('A (1).TXT')
    })

    test('the two forms of an accent are one name, stored composed', async () => {
        const alice = await member()
        const composed = 'caf\u00e9.txt'
        const parts = 'cafe\u0301.txt'
        const first = await make(alice, { name: parts })
        const second = await make(alice, { name: composed })
        expect([await nameOf(alice, first), await nameOf(alice, second)]).toEqual([
            composed,
            'caf\u00e9 (1).txt',
        ])
        const third = await make(alice)
        await update(alice, ITEMS, third.id, { name: parts })
        expect(await nameOf(alice, third)).toBe('caf\u00e9 (2).txt')
    })

    test('the server gives the times, the writer and the type', async () => {
        const alice = await member()
        const before = Date.now()
        const item = await make(alice, { name: 'a.docx', created_at: 5, updated: 5 })
        const row = (await rows(alice, ITEMS)).find(found => found.id === item.id)
        expect(row?.created_by).toBe(alice.id)
        expect(Number(row?.created_at)).toBeGreaterThanOrEqual(before)
        expect(row?.updated).toBe(row?.created_at)
        expect(row?.mime_type).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
    })
})

describe('the indexes', () => {
    const indexesOf = (name: 'access' | 'item_state') => schema.compiled.collections[name]?.indexes

    test('one share has one row for each item', () => {
        expect(indexesOf('access')).toContainEqual({ fields: ['item', 'share'], unique: true })
    })

    test('the recent items of a user have an index', () => {
        expect(indexesOf('item_state')).toContainEqual({
            fields: ['user', 'last_viewed_at'],
            unique: false,
        })
    })
})

describe('the name of an item', () => {
    const noPath = refused('bad_name')

    test.each(['a/b', '.', '..'])('"%s" is no name of a new item or of a rename', async name => {
        const owner = await member()
        await expect(make(owner, { name })).rejects.toMatchObject(noPath)
        await expect(makeFolder(owner, { name })).rejects.toMatchObject(noPath)
        const file = await make(owner)
        await expect(update(owner, ITEMS, file.id, { name })).rejects.toMatchObject(noPath)
    })

    test('other dots are a name', async () => {
        const owner = await member()
        for (const name of ['...', '.hidden', 'a..b']) {
            expect((await make(owner, { name })).name).toBe(name)
        }
    })

    test('an old item with such a name can move, go to the trash, come back and be shared', async () => {
        const [owner, person] = [await member(), await member()]
        const folder = await makeFolder(owner)
        const old = await make(owner)
        forceName(temporary, old.id, 'plans 3/4')

        await update(owner, ITEMS, old.id, { parent: folder.id })
        await update(owner, ITEMS, old.id, { trashed_at: Date.now() })
        await update(owner, ITEMS, old.id, { trashed_at: null })
        await update(owner, ITEMS, old.id, { description: 'Kept' })
        await share(owner, old, person)

        const now = (await rows(owner, ITEMS)).find(row => row.id === old.id)
        expect(now).toMatchObject({ name: 'plans 3/4', parent: folder.id, description: 'Kept' })
    })
})
