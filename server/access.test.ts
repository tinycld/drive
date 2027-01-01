import { newId, type Row } from '@ferrobase/client'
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
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const ACCESS = 'drive/access'

let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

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

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'viewer', ...values })

const ids = async (user: SignedInClient) => (await rows(user, ITEMS)).map(row => row.id)

/** The rows of `drive/access` of one item, as its owner reads them. */
const grantsOf = async (owner: SignedInClient, item: { id: string }) =>
    (await rows(owner, ACCESS))
        .filter(row => row.item === item.id)
        .map(({ user, group_id, role, can_write }) => ({ user, group_id, role, can_write }))

/** The items of an open query, as they are now. */
async function live({ connection }: SignedInClient, address: string) {
    const found = new Map<unknown, Row>()
    const add = (row: Row) => found.set(row.id, row)
    await new Promise<void>((resolve, reject) => {
        const end = connection.subscribe(
            address,
            { where: null },
            {
                onSnapshot(all) {
                    found.clear()
                    all.forEach(add)
                    resolve()
                },
                onDelta(changed, deletes) {
                    changed.forEach(add)
                    for (const id of deletes) found.delete(id)
                },
                onInsert: add,
                onUpdate: add,
                onDelete: id => found.delete(id),
                onError: reject,
            }
        )
        onTestFinished(() => end())
    })
    return found
}

test('a new share makes one row, and the end of the share ends it', async () => {
    const owner = await member()
    const other = await member()
    const item = await make(owner)
    const grant = await share(owner, item, { user: other.id, role: 'editor' })
    expect(await grantsOf(owner, item)).toEqual([
        { user: other.id, group_id: null, role: 'editor', can_write: true },
    ])
    await remove(owner, SHARES, grant.id)
    expect(await grantsOf(owner, item)).toEqual([])
    expect(await ids(other)).not.toContain(item.id)
})

test('a file in a shared folder gets the access of the folder', async () => {
    const owner = await member()
    const other = await member()
    const person = await member()
    const folder = await makeFolder(owner)
    const ofUser = await share(owner, folder, { user: other.id, role: 'editor' })
    const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
    await insert(manager, 'group_members', { id: newId(), group_id: group.id, user: person.id })
    await share(owner, folder, { group_id: group.id, role: 'commentor' })
    const seen = await live(other, ITEMS)

    const inner = await makeFolder(owner, { parent: folder.id })
    const file = await make(owner, { parent: inner.id })

    const expected = [
        { user: other.id, group_id: null, role: 'editor', can_write: true },
        { user: null, group_id: group.id, role: 'commentor', can_write: false },
    ]
    for (const item of [inner, file]) {
        expect(await grantsOf(owner, item)).toHaveLength(2)
        expect(await grantsOf(owner, item)).toEqual(expect.arrayContaining(expected))
    }
    await untilPasses(() => expect([...seen.keys()]).toContain(file.id))
    expect(await ids(person)).toContain(file.id)

    // The end of the share ends the rows that came from it, also those of the items in the folder
    await remove(owner, SHARES, ofUser.id)
    await untilPasses(() => expect([...seen.keys()]).not.toContain(file.id))
    expect(await ids(other)).not.toContain(inner.id)
    expect(await grantsOf(owner, file)).toHaveLength(1)
})

test('a folder and a file of one write get the access of the shared folder', async () => {
    const owner = await member()
    const other = await member()
    const folder = await makeFolder(owner)
    await share(owner, folder, { user: other.id })
    const inner = itemOf(owner, { is_folder: true, parent: folder.id })
    const file = itemOf(owner, { parent: inner.id })
    await owner.connection.write(
        [inner, file].map(row => ({ op: 'insert' as const, collection: ITEMS, row }))
    )
    expect(await ids(other)).toEqual(expect.arrayContaining([inner.id, file.id]))
})

test('the owner of the folder reads the file that an editor put there', async () => {
    const owner = await member()
    const editor = await member()
    const third = await member()
    const folder = await makeFolder(owner)
    await share(owner, folder, { user: editor.id, role: 'editor' })
    const file = await make(editor, { parent: folder.id })
    expect(await ids(owner)).toContain(file.id)
    expect(await grantsOf(editor, file)).toEqual(
        expect.arrayContaining([{ user: owner.id, group_id: null, role: 'owner', can_write: true }])
    )
    await update(owner, ITEMS, file.id, { name: 'By the folder owner' })

    // A folder of the editor in the folder keeps both owners
    const inner = await makeFolder(editor, { parent: folder.id })
    const deep = await make(owner, { parent: inner.id })
    expect(await ids(editor)).toContain(deep.id)
    await expect(ids(third)).resolves.not.toContain(deep.id)
    const owners = (await grantsOf(owner, deep)).filter(row => row.role === 'owner')
    expect(owners).toEqual([{ user: editor.id, group_id: null, role: 'owner', can_write: true }])

    await remove(owner, ITEMS, file.id)
    await expect(update(editor, ITEMS, file.id, { name: 'Gone' })).rejects.toMatchObject(unseen)
})

test('a lower role takes the right to write at once, also from the items in the folder', async () => {
    const owner = await member()
    const other = await member()
    const folder = await makeFolder(owner)
    const grant = await share(owner, folder, { user: other.id, role: 'editor' })
    const file = await make(owner, { parent: folder.id })
    const image = await make(owner, { attached_to: folder.id })
    const seen = await live(other, ACCESS)
    await update(other, ITEMS, file.id, { name: 'Before' })

    await update(owner, SHARES, grant.id, { role: 'viewer' })

    for (const item of [folder, file]) {
        expect(await grantsOf(owner, item)).toEqual([
            { user: other.id, group_id: null, role: 'viewer', can_write: false },
        ])
        await expect(update(other, ITEMS, item.id, { name: 'After' })).rejects.toMatchObject(denied)
    }
    await untilPasses(() =>
        expect([...seen.values()].map(row => row.can_write)).not.toContain(true)
    )

    // A higher role gives no right to write an attached file
    await update(owner, SHARES, grant.id, { role: 'editor' })
    await update(other, ITEMS, file.id, { name: 'Again' })
    await expect(update(other, ITEMS, image.id, { name: 'No' })).rejects.toMatchObject(denied)
})
