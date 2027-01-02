// The triggers of drive for the rules of automation
import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const ITEMS = 'drive/items'

let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer())
    clients = testClients(server)
    await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const member = () => clients.signIn('member')

async function makeRule(
    client: SignedInClient,
    trigger: string,
    scope: 'personal' | 'org' = 'personal'
) {
    const id = newId()
    await insert(client, 'core/rules', {
        id,
        name: 'rule',
        scope,
        owner: client.id,
        trigger_ref: `drive:${trigger}`,
        conditions: { match: 'all', groups: [] },
        actions: [{ uid: 'a', ref: 'core:notify', params: { title: 'About a file' } }],
    })
    return id
}

const make = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, {
        id: newId(),
        name: `File ${newId()}`,
        is_folder: false,
        owner: user.id,
        ...values,
    })
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    make(user, { is_folder: true, ...values })
const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, 'drive/shares', { id: newId(), item: item.id, role: 'editor', ...values })

async function runsOf(client: SignedInClient, rule: string) {
    await settleJobs(server)
    return (await rows(client, 'core/rule_runs')).filter(run => run.rule === rule)
}

describe('a new file', () => {
    test('a file of an editor starts the rule of the owner of the shared folder', async () => {
        const alice = await member()
        const bob = await member()
        const carol = await member()
        const stranger = await member()
        const folder = await makeFolder(alice)
        await share(alice, folder, { user: bob.id })
        const owner = await clients.signIn('owner')
        const group = await insert(owner, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
        await insert(owner, 'group_members', { id: newId(), group_id: group.id, user: carol.id })
        await share(alice, folder, { group_id: group.id })
        const ofAlice = await makeRule(alice, 'file-added')
        const ofCarol = await makeRule(carol, 'file-added')
        const ofStranger = await makeRule(stranger, 'file-added')
        const file = await make(bob, { parent: folder.id, name: 'Of Bob.txt' })
        expect(await runsOf(alice, ofAlice)).toMatchObject([
            { record_id: file.id, trigger_summary: { name: 'Of Bob.txt', is_folder: false } },
        ])
        expect(await runsOf(carol, ofCarol)).toHaveLength(1)
        expect(await runsOf(stranger, ofStranger)).toEqual([])
    })

    test('an attached file and a running copy start no rule', async () => {
        const alice = await member()
        const document = await make(alice)
        // The rules of the test above are on, so the document has a job. A late one would find the rule below
        await settleJobs(server)
        const rule = await makeRule(alice, 'file-added')
        await make(alice, { attached_to: document.id })
        // The mark of a WebDAV copy, which only the server sets
        await server.records.create(ITEMS, {
            id: newId(),
            name: 'Running',
            is_folder: false,
            owner: alice.id,
            trashed_at: 1,
        })
        expect(await runsOf(alice, rule)).toEqual([])
    })
})

describe('a share', () => {
    test('a new share starts the rule of the person who gets it', async () => {
        const alice = await member()
        const bob = await member()
        const file = await make(alice)
        const ofBob = await makeRule(bob, 'file-shared')
        const ofAlice = await makeRule(alice, 'file-shared')
        const given = await share(alice, file, { user: bob.id, role: 'viewer' })
        expect(await runsOf(bob, ofBob)).toMatchObject([
            { record_id: given.id, trigger_summary: { role: 'viewer' } },
        ])
        expect(await runsOf(alice, ofAlice)).toEqual([])
    })

    test('a new link starts the rule of the person who made it, with no token', async () => {
        const alice = await member()
        const file = await make(alice)
        const rule = await makeRule(alice, 'share-link-created')
        await server.records.create('drive/share_links', {
            id: newId(),
            token: 'a-secret-token',
            role: 'viewer',
            is_active: true,
            item: file.id,
            created_by: alice.id,
            owner: alice.id,
        })
        const runs = await runsOf(alice, rule)
        expect(runs).toHaveLength(1)
        expect(Object.keys(runs[0]?.trigger_summary ?? {}).sort()).toEqual([
            'created_by',
            'expires_at',
            'item',
            'role',
        ])
        expect(JSON.stringify(runs)).not.toContain('a-secret-token')
    })
})

describe('a rule of the organization', () => {
    // The run holds the name of the file, also of a private one
    test('gives its runs only to owners and admins, and nothing to the people of a shared folder', async () => {
        const manager = await clients.signIn('owner')
        const admin = await clients.signIn('admin')
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        await share(alice, folder, { user: bob.id })
        const rule = await makeRule(manager, 'file-added', 'org')
        const name = `Private ${newId()}.txt`
        const file = await make(bob, { parent: folder.id, name })
        for (const reader of [manager, admin]) {
            const runs = await runsOf(reader, rule)
            const ofFile = runs.filter(run => run.record_id === file.id)
            expect(ofFile).toMatchObject([{ trigger_summary: { name } }])
        }
        // The person who owns the shared folder and manages it, and an editor
        for (const person of [alice, bob]) {
            expect(await runsOf(person, rule)).toEqual([])
            const told = JSON.stringify(await rows(person, 'core/notifications'))
            expect(told).not.toContain(name)
            expect(told).not.toContain('About a file')
        }
        expect(JSON.stringify(await rows(manager, 'core/notifications'))).toContain('About a file')
        // The other tests make many files, and this rule runs on each
        await remove(manager, 'core/rules', rule)
    })
})

// Last: the runs of 2,500 events are not waited for, so no test can come after this one
test('a rule on a new file does not stop the writes of an import of 2,500 files', async () => {
    const alice = await member()
    await makeRule(alice, 'file-added')
    // 200 in one write: the most for a collection with an audit log
    for (let at = 0; at < 2500; at += 200) {
        const count = Math.min(200, 2500 - at)
        await alice.connection.write(
            Array.from({ length: count }, () => {
                const id = newId()
                const row = { id, name: `File ${id}`, is_folder: false, owner: alice.id }
                return { op: 'insert' as const, collection: ITEMS, row }
            })
        )
    }
    const written = (await rows(alice, ITEMS)).filter(row => row.owner === alice.id)
    expect(written).toHaveLength(2500)
})
