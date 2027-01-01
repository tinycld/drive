// A write of a large tree that does not end in time, until G199 of Ferrobase. This server gives a `beforeCommit` hook a
// fourth of its time, so a write within the bound ends in `hook_timeout`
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
import { RIGHTS_AT_MOST } from '../shared/limits'

const ITEMS = 'drive/items'
// All rows of the bound, so no write below is refused
const ROWS = RIGHTS_AT_MOST - 1

const temporary = mkdtempSync(join(tmpdir(), 'drive-timeout-'))
let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    const slow = { 'serverCode.beforeCommitLimitMs': '25' }
    server = await startCoreServer('test', slow).finally(() => vi.unstubAllEnvs())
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

const member = () => clients.signIn('member')

const make = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, {
        id: newId(),
        name: `File ${newId()}`,
        is_folder: true,
        owner: user.id,
        ...values,
    })

/** `inner`, with many files, in a folder that Bob has a share on. */
async function large() {
    const alice = await member()
    const bob = await member()
    const folder = await make(alice)
    const grant = await insert(alice, 'drive/shares', {
        id: newId(),
        item: folder.id,
        user: bob.id,
        role: 'editor',
    })
    const inner = await make(alice, { parent: folder.id })
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
        )
        const right = db.prepare(
            `INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, 'editor', 1)`
        )
        for (let at = 0; at < ROWS - 1; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, inner.id, alice.id)
            right.run(newId(), id, grant.id, bob.id)
        }
        db.exec('COMMIT')
    })
    return { alice, bob, folder, inner, grant }
}

/** The items, their marks and the access rows of the share, as one text. */
const stateOf = (share: unknown) =>
    database(db =>
        JSON.stringify(
            db
                .prepare(
                    `SELECT i.id, i.parent, i.trashed_at, i.trashed_root, a.id AS access, a.hidden
                     FROM drive_access AS a JOIN drive_items AS i ON i.id = a.item WHERE a.share = ? ORDER BY a.id`
                )
                .all(String(share))
        )
    )

const count = (user: SignedInClient, args: Row) =>
    user.connection.call('drive.countShared', args) as Promise<{ count: number }>

describe('a write of a large tree that does not end in time', () => {
    test('a move out of a share changes nothing, and the count is there for the text', async () => {
        const { alice, inner, grant } = await large()
        const before = stateOf(grant.id)
        await expect(update(alice, ITEMS, inner.id, { parent: null })).rejects.toMatchObject({
            code: 'hook_timeout',
        })
        expect(stateOf(grant.id)).toBe(before)
        const args = { item: inner.id, write: 'move', parent: null }
        expect(await count(alice, args)).toEqual({ count: ROWS })
    })

    test('a move to the trash changes nothing, and the count is there for the text', async () => {
        const { alice, inner, grant } = await large()
        const before = stateOf(grant.id)
        await expect(
            update(alice, ITEMS, inner.id, { trashed_at: Date.now() })
        ).rejects.toMatchObject({ code: 'hook_timeout' })
        expect(stateOf(grant.id)).toBe(before)
        expect(await count(alice, { item: inner.id, write: 'trash' })).toEqual({ count: ROWS })
    })

    test('the count is only for a person who may do the write', async () => {
        const { alice, bob, inner } = await large()
        const stranger = await member()
        const noItem = { code: 'rejected', reason: 'no_such_item' }
        const trash = { item: inner.id, write: 'trash' }
        await expect(count(stranger, trash)).rejects.toMatchObject(noItem)
        // Only the owner of an item takes it to the root
        const out = { item: inner.id, write: 'move', parent: null }
        await expect(count(bob, out)).rejects.toMatchObject(noItem)
        expect(await count(alice, out)).toEqual({ count: ROWS })
    })
})
