// A write of a large tree that does not end in time, until G199 of Ferrobase. A write within its bound can still do that
// on a very busy server. This server gives a `beforeCommit` hook 6 ms in place of 100, so it happens each time.
//
// The setup writes run under the same limit. Measured 2027-01-01 on an Apple M4 Pro: at 1 and 2 ms an insert of an item
// or of a share can end in `hook_timeout`, at 8 ms none did. The writes at a bound all ended in time at 16 ms, and
// the trash also at 12 ms. So 6 has room on each side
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
import { MOST_SHARED_IN_A_MOVE, MOST_SHARED_IN_A_TRASH } from '../shared/limits'

const ITEMS = 'drive/items'

const temporary = mkdtempSync(join(tmpdir(), 'drive-timeout-'))
let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    const slow = { 'serverCode.beforeCommitLimitMs': '6' }
    // No seed: its writes do not end in 6 ms on a busy machine
    server = await startCoreServer('firstrun', slow).finally(() => vi.unstubAllEnvs())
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

interface Fill {
    parent: unknown
    owner: string
    share: unknown
    count: number
    hidden?: number
}

/** Files with a row of the share, written to the database file: a write of each through the server takes too long. */
function fill({ parent, owner, share, count, hidden = 0 }: Fill) {
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
        )
        const right = db.prepare(
            `INSERT INTO drive_access (id, item, share, user, role, can_write, hidden)
             SELECT ?, ?, id, user, role, 1, ? FROM drive_shares WHERE id = ?`
        )
        for (let at = 0; at < count; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, String(parent), owner)
            right.run(newId(), id, hidden, String(share))
        }
        db.exec('COMMIT')
    })
}

/** `inner`, with `rows` rows of the share in it and below, in a folder that Bob has a share on. */
async function large(rows: number) {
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
    fill({ parent: inner.id, owner: alice.id, share: grant.id, count: rows - 1 })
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

describe('the delete for good of a folder with a folder of another person', () => {
    test('stops when the move of that folder does not end in time', async () => {
        const { alice, bob, folder, grant } = await large(1)
        const ofBob = await make(bob, { parent: folder.id })
        await update(alice, ITEMS, folder.id, { trashed_at: Date.now() })
        await server.jobs.idle()
        // Within the bound of a move, with the two rows of the folder itself. Hidden: the folder is in the trash
        const filled = MOST_SHARED_IN_A_MOVE - 2
        fill({ parent: ofBob.id, owner: bob.id, share: grant.id, count: filled, hidden: 1 })
        const before = stateOf(grant.id)

        await alice.connection.call('drive.deleteForever', { item: folder.id })
        await server.jobs.drain({ withinMs: 120_000 })

        const { jobs } = await server.jobs.list()
        expect(jobs.filter(job => job.name === 'drive.delete-tree')).toEqual([])
        const stops =
            "SELECT count(*) AS n FROM core_audit_logs WHERE resource_id = ? AND metadata LIKE '%delete_stopped%'"
        expect(database(db => db.prepare(stops).get(String(ofBob.id))?.n)).toBe(1)
        // The two items of Alice below the folder are gone before the move, and the rest stays
        expect(JSON.parse(stateOf(grant.id)).length).toBeGreaterThan(filled)
        expect(before).toContain(String(ofBob.id))
    })
})

describe('a write of a large tree that does not end in time', () => {
    test('a move out of a share changes nothing', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_MOVE)
        const before = stateOf(grant.id)
        await expect(update(alice, ITEMS, inner.id, { parent: null })).rejects.toMatchObject({
            code: 'hook_timeout',
        })
        expect(stateOf(grant.id)).toBe(before)
    })

    test('a move to the trash changes nothing', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TRASH)
        const before = stateOf(grant.id)
        await expect(
            update(alice, ITEMS, inner.id, { trashed_at: Date.now() })
        ).rejects.toMatchObject({ code: 'hook_timeout' })
        expect(stateOf(grant.id)).toBe(before)
    })
})
