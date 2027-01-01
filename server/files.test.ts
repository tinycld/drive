// The bytes that drive counts and the real size of a file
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
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'

const ITEMS = 'drive/items'
const VERSIONS = 'drive/versions'

const full = { code: 'rejected', reason: 'storage_full' }

let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient
let setQuota: (bytes: number) => Promise<void>

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    manager = await clients.signIn('owner')
    const row = { id: newId(), app: 'core', name: 'storage_limit_bytes' }
    await insert(manager, 'core/settings', { ...row, value: 0 })
    setQuota = async bytes => {
        await update(manager, 'core/settings', row.id, { value: bytes })
    }
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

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

async function fileItem(owner: SignedInClient, text: string, size = text.length) {
    const row = { id: newId(), name: `File ${newId()}`, is_folder: false, owner: owner.id }
    await insert(owner, ITEMS, { ...row, file: await upload(owner, text), size })
    return row
}

const itemRow = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, ITEMS)).find(row => row.id === item.id)

/** The bytes of the counter of a user, or of all of drive with no user. */
async function counted(user: SignedInClient | null) {
    const entry = `drive:${user?.id ?? ''}`
    const found = (await rows(manager, 'core/storage_usage')).find(row => row.entry === entry)
    return Number(found?.bytes ?? 0)
}

const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>

describe('the size of a file', () => {
    test('a wrong size of the client is corrected', async () => {
        const alice = await member()
        const small = await fileItem(alice, 'four', 9_000)
        const large = await fileItem(alice, 'sixteen bytes...', 0)
        await server.jobs.idle()
        expect((await itemRow(alice, small))?.size).toBe(4)
        expect((await itemRow(alice, large))?.size).toBe(16)
        expect(await counted(alice)).toBe(20)
    })

    test('an item with no file has no size', async () => {
        const alice = await member()
        const row = { id: newId(), name: 'Nothing', is_folder: false, owner: alice.id }
        await insert(alice, ITEMS, { ...row, size: 5_000_000 })
        expect((await itemRow(alice, row))?.size).toBe(0)
        expect(await counted(alice)).toBe(0)
    })
})

describe('the storage of the owner', () => {
    test('the storage of the owner counts items and versions', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'one')
        await call(alice, 'drive.replaceFile', {
            item: item.id,
            file: await upload(alice, 'three'),
        })
        await call(alice, 'drive.snapshot', { item: item.id, label: '' })
        await server.jobs.idle()
        // The content of now, the version of the first content and the version of the second one
        expect(await counted(alice)).toBe(5 + 3 + 5)
    })

    test('a file above the limit is refused with the refusal of core', async () => {
        const alice = await member()
        onTestFinished(() => setQuota(0))
        // The limit of each user
        await setQuota(10)
        await expect(fileItem(alice, 'x'.repeat(20))).rejects.toMatchObject(full)
        expect(await counted(alice)).toBe(0)
    })

    test('a full storage refuses the upload, and a size that a client hid is counted', async () => {
        const alice = await member()
        onTestFinished(() => setQuota(0))
        await setQuota(100)
        // The client says 0, so the write passes. The real size is then counted, also above the limit
        const hidden = await fileItem(alice, 'x'.repeat(200), 0)
        await server.jobs.idle()
        expect((await itemRow(alice, hidden))?.size).toBe(200)
        expect(await counted(alice)).toBe(200)
        await expect(fileItem(alice, 'more')).rejects.toMatchObject(full)
        const file = await upload(alice, 'next')
        await expect(
            call(alice, 'drive.replaceFile', { item: hidden.id, file })
        ).rejects.toMatchObject(full)
    })

    test('the versions follow a new owner of the item', async () => {
        const alice = await member()
        const bob = await member()
        const item = await fileItem(alice, 'one')
        await call(alice, 'drive.replaceFile', {
            item: item.id,
            file: await upload(alice, 'three'),
        })
        await server.jobs.idle()
        expect(await counted(alice)).toBe(5 + 3)
        // Server code gives the item to another person
        await server.records.update(ITEMS, item.id, { owner: bob.id })
        await server.jobs.idle()
        const versions = (await rows(bob, VERSIONS)).filter(row => row.item === item.id)
        expect(versions.map(row => row.owner)).toEqual([bob.id])
        expect(await counted(alice)).toBe(0)
        expect(await counted(bob)).toBe(5 + 3)
    })
})
