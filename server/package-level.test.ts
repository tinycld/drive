// The level of a user in drive, for each way to read drive. The app has the fixture package `drivestub`, which gives a
// kind of document (for the render of a version) and a function that asks `roleOn`. A public link works by routes,
// which drive does not have yet, so it has no case here.
import { newId, type Row } from '@ferrobase/client'
import { startServer } from '@ferrobase/client/testing'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { appWithStub, stubBinary } from '../tests/app-with-stub'

const ITEMS = 'drive/items'
const LEVELS = 'core/org_pkg_access'
const COMMENTS = 'drivestub/comments'
const TYPE = 'application/x-drivestub'
const COLLECTIONS = [
    ITEMS,
    'drive/shares',
    'drive/access',
    'drive/item_state',
    'drive/versions',
    'drive/share_links',
    'drive/item_texts',
] as const

let app: ReturnType<typeof appWithStub>
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    app = appWithStub()
    server = await startServer({ app: app.dir, env: 'test', binary: stubBinary() })
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
    app?.remove()
})

type Role = 'owner' | 'admin' | 'member' | 'guest'

async function upload(user: SignedInClient, text: string): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': TYPE, 'x-file-name': 'a.txt' },
        body: text,
    })
    return ((await answer.json()) as { id: string }).id
}

const itemOf = (owner: { id: string }, values: Row = {}) => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})

/**
 * A person with one row in each collection that they read: a document of another member that is shared with them, and an
 * own item, which server code makes because a guest makes none.
 */
async function personOf(role: Role) {
    const other = await clients.signIn('member')
    const person = await clients.signIn(role)

    const file = await upload(other, 'one')
    const shared = await insert(other, ITEMS, itemOf(other, { file, size: 3, mime_type: TYPE }))
    const grant = { id: newId(), item: shared.id, user: person.id, role: 'editor' }
    await insert(other, 'drive/shares', grant)
    await other.connection.call('drive.snapshot' as never, { item: shared.id } as never)
    const version = (await rows(other, 'drive/versions')).find(row => row.item === shared.id)

    const own = itemOf(person, { name: `Own ${newId()}` })
    await server.records.create(ITEMS, own)
    await server.records.create('drive/item_state', {
        item: shared.id,
        user: person.id,
        is_starred: true,
    })
    await server.records.create('drive/share_links', {
        token: newId().padEnd(64, 'x'),
        role: 'viewer',
        is_active: true,
        item: own.id,
        created_by: person.id,
        owner: person.id,
    })
    const comment = { id: newId(), item: shared.id, body: 'Hello' }
    await insert(other, COMMENTS, comment)
    // The job that reads the words of the document
    await server.jobs.idle()

    return {
        person,
        item: { id: String(shared.id), name: String(shared.name), file },
        version: { id: String(version?.id), file: String(version?.file) },
        comment: comment.id,
    }
}

type Setup = Awaited<ReturnType<typeof personOf>>

/** The ids that a new read of each collection gives. */
async function synced(person: SignedInClient) {
    const found: Record<string, string[]> = {}
    for (const address of COLLECTIONS) {
        found[address] = (await rows(person, address)).map(row => String(row.id)).sort()
    }
    return found
}

/** A live query on each collection, as a screen that stays open has it. */
function watched(person: SignedInClient) {
    const shown = new Map<string, Set<string>>()
    const ends = COLLECTIONS.map(address => {
        const ids = new Set<string>()
        shown.set(address, ids)
        return person.connection.subscribe(
            address,
            { where: null },
            {
                onSnapshot(found) {
                    ids.clear()
                    for (const row of found) ids.add(String(row.id))
                },
                onDelta() {},
                onInsert: row => ids.add(String(row.id)),
                onUpdate() {},
                onDelete: id => ids.delete(id),
                onError(error) {
                    throw error
                },
            }
        )
    })
    return {
        now: () =>
            Object.fromEntries(
                COLLECTIONS.map(name => [name, [...(shown.get(name) ?? [])].sort()])
            ),
        end() {
            for (const end of ends) end()
        },
    }
}

const statusOf = async (person: SignedInClient, path: string) => (await person.fetch(path)).status

const post = (person: SignedInClient, path: string, body: Row) =>
    person.fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })

const call = (person: SignedInClient, name: string, args: unknown) =>
    person.connection.call(name as never, args as never) as Promise<unknown>

/** A DAV client of the person, with an app password as a file client has one. */
async function davOf(person: SignedInClient) {
    const made = await post(person, '/api/auth/app-passwords', { name: 'Files', scopes: ['dav'] })
    const { password } = (await made.json()) as { password: string }
    const email = String((await server.records.get('users', person.id))?.email)
    const authorization = `Basic ${btoa(`${email}:${password}`)}`
    return async (method: 'PROPFIND' | 'GET', name = '') => {
        const path = `/dav/files/${person.id}/drive/${encodeURIComponent(name)}`
        const headers = { authorization, depth: '1' }
        const answer = await server.fetch(path, { method, headers })
        return { status: answer.status, text: await answer.text() }
    }
}

/** What each way to read that is no sync gives. */
async function otherReads(
    { person, item, version }: Setup,
    dav: Awaited<ReturnType<typeof davOf>>
) {
    const listed = await dav('PROPFIND')
    const exported = await post(person, '/api/drive/export', { item: item.id, to: 'pdf' })
    return {
        // `ctx.db`, with the rules of the caller
        currentFile: await call(person, 'drive.currentFile', { item: item.id }).then(
            () => 'given',
            () => 'refused'
        ),
        // `roleOn`, as server code of a peer asks it
        role: await call(person, 'drivestub.role', item.id),
        file: await statusOf(person, `/api/files/${item.file}`),
        versionFile: await statusOf(person, `/api/files/${version.file}`),
        render: await statusOf(person, `/api/drive/versions/render?version=${version.id}`),
        compare: await statusOf(
            person,
            `/api/drive/versions/compare?version=${version.id}&with=current`
        ),
        // The type has no export: 422 says that the caller passed the check of access
        export: exported.status,
        davList: listed.text.includes(item.name),
        davGet: (await dav('GET', item.name)).status,
    }
}

const READS = {
    currentFile: 'given',
    role: 'editor',
    file: 200,
    versionFile: 200,
    render: 200,
    compare: 200,
    export: 422,
    davList: true,
    davGet: 200,
}

const NOTHING = {
    currentFile: 'refused',
    role: null,
    file: 404,
    versionFile: 404,
    render: 404,
    compare: 404,
    export: 404,
    davList: false,
    davGet: 404,
}

const empty = Object.fromEntries(COLLECTIONS.map(name => [name, [] as string[]]))

interface Case {
    who: string
    role: Role
    /** The level of the row that comes while the live queries are open. Null: no row comes. */
    level: 'none' | 'readonly' | null
    sees: 'all' | 'nothing'
    /** The reason of the refusal of a write. Null: the write passes. */
    refused: string | null
}

const CASES: Case[] = [
    { who: 'a member', role: 'member', level: 'none', sees: 'nothing', refused: 'any' },
    {
        who: 'a member',
        role: 'member',
        level: 'readonly',
        sees: 'all',
        refused: 'package_read_only',
    },
    {
        who: 'a guest with a share',
        role: 'guest',
        level: null,
        sees: 'all',
        refused: 'package_no_access',
    },
    { who: 'a guest with a share', role: 'guest', level: 'none', sees: 'nothing', refused: 'any' },
    { who: 'an owner', role: 'owner', level: 'none', sees: 'all', refused: null },
    { who: 'an admin', role: 'admin', level: 'none', sees: 'all', refused: null },
]

// A guest has no export with no row of a level, as `POST /api/drive/export` asks for a level (`server/export.ts`)
const readsOf = ({ role, sees }: Case) => {
    if (sees === 'nothing') return NOTHING
    return role === 'guest' ? { ...READS, export: 404 } : READS
}

describe.each(CASES)('$who with the row $level', entry => {
    test(`sees ${entry.sees}, and all again after the row goes`, async () => {
        const setup = await personOf(entry.role)
        const { person, item, comment } = setup
        const dav = await davOf(person)
        const before = await synced(person)
        // Each collection has a row, so an empty read says something. A guest reads no link
        for (const address of COLLECTIONS) {
            const isLinkOfGuest = address === 'drive/share_links' && entry.role === 'guest'
            expect(before[address]?.length === 0, address).toBe(isLinkOfGuest)
        }
        const live = watched(person)
        await vi.waitFor(() => expect(live.now()).toEqual(before))

        const row = { id: newId(), user: person.id, pkg: 'drive', access: entry.level }
        if (entry.level) await insert(manager, LEVELS, row)
        const expected = entry.sees === 'all' ? before : empty
        await vi.waitFor(() => expect(live.now()).toEqual(expected))
        expect(await synced(person)).toEqual(expected)
        expect(await otherReads(setup, dav)).toEqual(readsOf(entry))
        // The rows of a peer do not ask the level of drive (`schema/drive-rules.ts`)
        expect((await rows(person, COMMENTS)).map(({ id }) => id)).toContain(comment)

        const rename = update(person, ITEMS, item.id, { name: `Renamed ${newId()}` })
        if (entry.refused === null) await rename
        else if (entry.refused === 'any') await expect(rename).rejects.toBeTruthy()
        else await expect(rename).rejects.toMatchObject({ reason: entry.refused })
        const made = insert(person, ITEMS, itemOf(person))
        // A guest makes no item by the rules
        if (entry.refused === null) await made
        else await expect(made).rejects.toBeTruthy()

        if (entry.level) await remove(manager, LEVELS, row.id)
        const after = await synced(person)
        expect(after['drive/share_links']).toEqual(before['drive/share_links'])
        expect(after['drive/item_state']).toEqual(before['drive/item_state'])
        expect(after[ITEMS]).toEqual(expect.arrayContaining(before[ITEMS] ?? []))
        await vi.waitFor(() => expect(live.now()).toEqual(after))
        live.end()
    })
})
