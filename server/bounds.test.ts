// The bounds of the writes that change many rows of `drive/access` in one transaction (`shared/limits.ts`): each write
// passes at its bound, and one row above is refused
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import {
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_MOVE_INSIDE,
    MOST_SHARED_IN_A_ROLE_CHANGE,
    MOST_SHARED_IN_A_TRASH,
    roleChangeTooLarge,
    sharedTooOften,
} from '../shared/limits'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'

const temporary = mkdtempSync(join(tmpdir(), 'drive-bounds-'))
let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    server = await startCoreServer().finally(() => vi.unstubAllEnvs())
    clients = testClients(server)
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

const make = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, {
        id: newId(),
        name: `File ${newId()}`,
        is_folder: true,
        owner: user.id,
        ...values,
    })

/** `inner`, in a folder that Bob has a share on, with `rows` rows of that share in `inner` and below. */
async function large(rows: number) {
    const alice = await clients.signIn('member')
    const bob = await clients.signIn('member')
    const folder = await make(alice)
    const grant = await insert(alice, SHARES, {
        id: newId(),
        item: folder.id,
        user: bob.id,
        role: 'editor',
    })
    const inner = await make(alice, { parent: folder.id })
    const other = await make(alice, { parent: folder.id })
    await server.jobs.idle()
    // Written to the database file: the write of each through the server takes too long
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
        )
        const right = db.prepare(
            `INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, 'editor', 1)`
        )
        // `inner` has one row itself
        for (let at = 1; at < rows; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, inner.id, alice.id)
            right.run(newId(), id, grant.id, bob.id)
        }
        db.exec('COMMIT')
    })
    return { alice, inner, other, grant }
}

/** The rows of the share, as one text. */
const rightsOf = (share: unknown) =>
    database(db =>
        JSON.stringify(
            db
                .prepare(
                    'SELECT item, role, can_write, hidden FROM drive_access WHERE share = ? ORDER BY item'
                )
                .all(String(share))
        )
    )

const rowCount = (share: unknown) => (JSON.parse(rightsOf(share)) as Row[]).length

const refused = (message: string) => ({
    code: 'rejected',
    reason: 'too_many_shared_items',
    message,
})

describe('a move out of a share', () => {
    const out = (user: SignedInClient, item: { id: string }) =>
        update(user, ITEMS, item.id, { parent: null })

    test('passes at the bound', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_MOVE)
        await out(alice, inner)
        // The shared folder and the other folder in it keep their rows
        expect(rowCount(grant.id)).toBe(2)
    })

    test('is refused one row above', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_MOVE + 1)
        const before = rightsOf(grant.id)
        await expect(out(alice, inner)).rejects.toMatchObject(
            refused(sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_MOVE }))
        )
        expect(rightsOf(grant.id)).toBe(before)
    })
})

describe('a move inside a share', () => {
    const inside = (user: SignedInClient, item: { id: string }, parent: { id: string }) =>
        update(user, ITEMS, item.id, { parent: parent.id })

    test('passes at the bound, and keeps each row', async () => {
        const { alice, inner, other, grant } = await large(MOST_SHARED_IN_A_MOVE_INSIDE)
        const before = rightsOf(grant.id)
        await inside(alice, inner, other)
        expect(rightsOf(grant.id)).toBe(before)
    })

    test('is refused one row above', async () => {
        const { alice, inner, other } = await large(MOST_SHARED_IN_A_MOVE_INSIDE + 1)
        await expect(inside(alice, inner, other)).rejects.toMatchObject(
            refused(sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_MOVE_INSIDE }))
        )
    })
})

describe('a move to the trash', () => {
    const trash = (user: SignedInClient, item: { id: string }) =>
        update(user, ITEMS, item.id, { trashed_at: Date.now() })
    const hidden = (share: unknown) =>
        (JSON.parse(rightsOf(share)) as Row[]).filter(row => row.hidden === 1).length

    test('passes at the bound', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TRASH)
        await trash(alice, inner)
        expect(hidden(grant.id)).toBe(MOST_SHARED_IN_A_TRASH)
    })

    test('is refused one row above', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TRASH + 1)
        await expect(trash(alice, inner)).rejects.toMatchObject(
            refused(sharedTooOften('trash', { moreThan: MOST_SHARED_IN_A_TRASH }))
        )
        expect(hidden(grant.id)).toBe(0)
    })
})

describe('a new role of a share', () => {
    const toViewer = (user: SignedInClient, grant: { id: string }) =>
        update(user, SHARES, grant.id, { role: 'viewer' })
    const viewers = (share: unknown) =>
        (JSON.parse(rightsOf(share)) as Row[]).filter(row => row.role === 'viewer').length

    // The share also has a row of its folder and of the other folder in it
    test('passes at the bound', async () => {
        const { alice, grant } = await large(MOST_SHARED_IN_A_ROLE_CHANGE - 2)
        await toViewer(alice, grant)
        expect(viewers(grant.id)).toBe(MOST_SHARED_IN_A_ROLE_CHANGE)
    })

    test('is refused one row above', async () => {
        const { alice, grant } = await large(MOST_SHARED_IN_A_ROLE_CHANGE - 1)
        await expect(toViewer(alice, grant)).rejects.toMatchObject(refused(roleChangeTooLarge))
        expect(viewers(grant.id)).toBe(0)
    })

    test('counts the rows of all shares of one write', async () => {
        const first = await large(MOST_SHARED_IN_A_ROLE_CHANGE / 2)
        const { alice } = first
        const friend = await clients.signIn('member')
        const second = await insert(alice, SHARES, {
            id: newId(),
            item: first.inner.id,
            user: friend.id,
            role: 'editor',
        })
        await server.jobs.drain({ withinMs: 120_000 })
        const ops = [first.grant, second].map(share => ({
            op: 'update' as const,
            collection: SHARES,
            id: share.id,
            set: { role: 'viewer' },
        }))
        await expect(alice.connection.write(ops)).rejects.toMatchObject(refused(roleChangeTooLarge))
        expect(viewers(first.grant.id)).toBe(0)
    })
})
