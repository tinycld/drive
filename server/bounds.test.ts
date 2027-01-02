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
    MOST_ITEMS_IN_A_TREE_WRITE,
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_ROLE_CHANGE,
    MOST_SHARED_IN_A_TRASH,
    MOST_SHARED_IN_A_TREE_MOVE,
    MOST_SHARED_IN_A_TREE_TRASH,
    roleChangeTooLarge,
    SHARED_FOR_A_FILE,
    SHARED_FOR_A_FOLDER,
    sharedTooOften,
    tooManyFolders,
    tooManyItems,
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
    // `inner` has one row itself
    fill({ folder: inner, count: rows - 1, owner: alice, grant, reader: bob })
    return { alice, bob, inner, other, grant }
}

interface Fill {
    folder: { id: string }
    count: number
    owner: { id: string }
    reader: { id: string }
    /** Null: the row of the owner of the tree */
    grant: { id: string } | null
}

/** Written to the database file: the write of each file through the server takes too long. */
function fill({ folder, count, owner, reader, grant }: Fill) {
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
        )
        const right = db.prepare(
            'INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, ?, 1)'
        )
        for (let at = 0; at < count; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, folder.id, owner.id)
            right.run(
                newId(),
                id,
                grant ? String(grant.id) : null,
                reader.id,
                grant ? 'editor' : 'owner'
            )
        }
        db.exec('COMMIT')
    })
}

const moveOf = (item: { id: string }, values: Row) => ({
    op: 'update' as const,
    collection: ITEMS,
    id: item.id,
    set: values,
})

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

    // No row goes away, so the hook walks no tree and counts no row
    test('has no bound, and keeps each row', async () => {
        const { alice, inner, other, grant } = await large(MOST_SHARED_IN_A_MOVE * 5)
        const before = rightsOf(grant.id)
        await inside(alice, inner, other)
        expect(rightsOf(grant.id)).toBe(before)
    })
})

describe('several folders in one write', () => {
    /** `inner` and `other`, with `rows` rows of the share in both together. */
    async function two(rows: number) {
        const half = Math.floor(rows / 2)
        const found = await large(half)
        const { alice, bob, other, grant } = found
        fill({ folder: other, count: rows - half - 1, owner: alice, grant, reader: bob })
        return found
    }
    const out = { parent: null }
    const toTrash = () => ({ trashed_at: Date.now() })
    const write = ({ alice, inner, other }: Awaited<ReturnType<typeof two>>, values: () => Row) =>
        alice.connection.write([moveOf(inner, values()), moveOf(other, values())])

    test('a move out passes at the bound', async () => {
        const found = await two(MOST_SHARED_IN_A_MOVE)
        await write(found, () => out)
        expect(rowCount(found.grant.id)).toBe(1)
    })

    test('a move out is refused one row above, and changes nothing', async () => {
        const found = await two(MOST_SHARED_IN_A_MOVE + 1)
        const before = rightsOf(found.grant.id)
        await expect(write(found, () => out)).rejects.toMatchObject(
            refused(sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_MOVE }))
        )
        expect(rightsOf(found.grant.id)).toBe(before)
    })

    test('a move to the trash passes at the bound', async () => {
        const found = await two(MOST_SHARED_IN_A_TRASH)
        await write(found, toTrash)
    })

    test('a move to the trash is refused one row above, and changes nothing', async () => {
        const found = await two(MOST_SHARED_IN_A_TRASH + 1)
        const before = rightsOf(found.grant.id)
        await expect(write(found, toTrash)).rejects.toMatchObject(
            refused(sharedTooOften('trash', { moreThan: MOST_SHARED_IN_A_TRASH }))
        )
        expect(rightsOf(found.grant.id)).toBe(before)
    })
})

describe('a folder that leaves the tree of another person', () => {
    /** `mine` of Bob, in a folder of Alice, with `rows` rows of Alice as the owner of the tree. */
    async function inTree(rows: number) {
        const alice = await clients.signIn('member')
        const bob = await clients.signIn('member')
        const top = await make(alice)
        await insert(alice, SHARES, { id: newId(), item: top.id, user: bob.id, role: 'editor' })
        const mine = await make(bob, { parent: top.id })
        await server.jobs.idle()
        // `mine` has one row of Alice itself
        fill({ folder: mine, count: rows - 1, owner: bob, grant: null, reader: alice })
        return { bob, mine }
    }
    const rowsOf = (folder: { id: string }) =>
        database(db =>
            Number(
                db
                    .prepare(
                        `SELECT count(*) AS n FROM drive_access AS a JOIN drive_items AS i ON i.id = a.item
                            WHERE a.share IS NULL AND (i.id = ? OR i.parent = ?)`
                    )
                    .get(folder.id, folder.id)?.n
            )
        )

    test('moves at the bound, and loses the rows of that person', async () => {
        const { bob, mine } = await inTree(MOST_SHARED_IN_A_MOVE / 2)
        await update(bob, ITEMS, mine.id, { parent: null })
        expect(rowsOf(mine)).toBe(0)
    })

    test('is refused above the bound', async () => {
        const { bob, mine } = await inTree(MOST_SHARED_IN_A_MOVE + 1)
        await expect(update(bob, ITEMS, mine.id, { parent: null })).rejects.toMatchObject(
            refused(sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_MOVE }))
        )
        expect(rowsOf(mine)).toBe(MOST_SHARED_IN_A_MOVE + 1)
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

// `drive.moveTree` does the rows in its transaction, so it passes above the bounds of a normal write
describe('a write of `drive.moveTree`', () => {
    const call = (user: SignedInClient, ids: unknown[], write: 'move' | 'trash') =>
        user.connection.call('drive.moveTree', {
            items: ids,
            write,
            ...(write === 'move' && { parent: null }),
        })
    const hidden = (share: unknown) =>
        (JSON.parse(rightsOf(share)) as Row[]).filter(row => row.hidden === 1).length

    test('moves a folder at its bound', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TREE_MOVE)
        await call(alice, [inner.id], 'move')
        expect(rowCount(grant.id)).toBe(2)
    })

    test('refuses a move one row above, and changes nothing', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TREE_MOVE + 1)
        const before = rightsOf(grant.id)
        await expect(call(alice, [inner.id], 'move')).rejects.toMatchObject(
            refused(sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_TREE_MOVE }))
        )
        expect(rightsOf(grant.id)).toBe(before)
    })

    // The rights of an attached item come from its document, so its move takes no row
    test('does not count the rows of an attached folder that moves', async () => {
        const alice = await clients.signIn('member')
        const bob = await clients.signIn('member')
        const doc = await make(alice, { is_folder: false })
        // A row that the new folder does not have
        await insert(alice, SHARES, { id: newId(), item: doc.id, user: bob.id, role: 'editor' })
        const attached = await make(alice, { attached_to: doc.id })
        const to = await make(alice)
        fill({
            folder: attached,
            count: MOST_SHARED_IN_A_TREE_MOVE + 1,
            owner: alice,
            grant: null,
            reader: bob,
        })
        await expect(call(alice, [attached.id], 'move')).resolves.toEqual({ written: 0 })
        await expect(
            alice.connection.call('drive.moveTree', {
                items: [attached.id],
                write: 'move',
                parent: to.id,
            })
        ).resolves.toEqual({ written: 1 })
    })

    test('puts a folder in the trash at its bound', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TREE_TRASH)
        await call(alice, [inner.id], 'trash')
        expect(hidden(grant.id)).toBe(MOST_SHARED_IN_A_TREE_TRASH)
    })

    test('refuses a move to the trash one row above', async () => {
        const { alice, inner, grant } = await large(MOST_SHARED_IN_A_TREE_TRASH + 1)
        await expect(call(alice, [inner.id], 'trash')).rejects.toMatchObject(
            refused(sharedTooOften('trash', { moreThan: MOST_SHARED_IN_A_TREE_TRASH }))
        )
        expect(hidden(grant.id)).toBe(0)
    })

    /** `count` folders of a shared folder, with `rows` rows of the share in them together. */
    async function list(count: number, rows: number) {
        const { alice, bob, other, grant } = await large(1)
        const ids: string[] = []
        for (let at = 0; at < count; at += 1) {
            ids.push(String((await make(alice, { parent: other.id })).id))
        }
        await server.jobs.idle()
        fill({
            folder: { id: String(ids[0]) },
            count: rows - count,
            owner: alice,
            grant,
            reader: bob,
        })
        return { alice, ids, grant }
    }

    // All but the first folder are empty, so each one counts as a file
    const allowed =
        MOST_SHARED_IN_A_TREE_TRASH - SHARED_FOR_A_FILE * (MOST_ITEMS_IN_A_TREE_WRITE - 1)

    /** `count` folders of a shared folder with one file in each. */
    async function fullFolders(count: number) {
        const { alice, ids, grant } = await list(count, count)
        for (const id of ids) {
            fill({ folder: { id }, count: 1, owner: alice, grant, reader: { id: alice.id } })
        }
        return { alice, ids }
    }
    const mostFolders = Math.floor(MOST_SHARED_IN_A_TREE_TRASH / SHARED_FOR_A_FOLDER) + 1

    test('takes the most folders with something in them, and one more is refused', async () => {
        const { alice, ids } = await fullFolders(mostFolders + 1)
        await expect(call(alice, ids, 'trash')).rejects.toMatchObject({
            reason: 'too_many_items',
            message: tooManyFolders,
        })
        await expect(call(alice, ids.slice(1), 'trash')).resolves.toEqual({
            written: mostFolders,
        })
    })

    test('takes the most items, with the rows that they may have', async () => {
        const { alice, ids, grant } = await list(MOST_ITEMS_IN_A_TREE_WRITE, allowed)
        await call(alice, ids, 'trash')
        expect(hidden(grant.id)).toBe(allowed)
    })

    test('counts each item against the rows', async () => {
        const { alice, ids, grant } = await list(MOST_ITEMS_IN_A_TREE_WRITE, allowed + 1)
        await expect(call(alice, ids, 'trash')).rejects.toMatchObject(
            refused(sharedTooOften('trash', { moreThan: allowed }))
        )
        expect(hidden(grant.id)).toBe(0)
    })

    test('refuses one item more', async () => {
        const { alice, ids } = await list(
            MOST_ITEMS_IN_A_TREE_WRITE + 1,
            MOST_ITEMS_IN_A_TREE_WRITE + 1
        )
        await expect(call(alice, ids, 'trash')).rejects.toMatchObject({
            reason: 'too_many_items',
            message: tooManyItems,
        })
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

// Each editor adds rows of the owner of a tree, so the question about a folder must not grow with them
describe('an own folder leaves its tree when the tree has very many files of others', () => {
    async function crowded() {
        const alice = await clients.signIn('member')
        const bob = await clients.signIn('member')
        const team = await make(alice)
        await insert(alice, SHARES, { id: newId(), item: team.id, user: bob.id, role: 'editor' })
        const away = await make(bob)
        await insert(bob, SHARES, { id: newId(), item: away.id, user: alice.id, role: 'editor' })
        const mine = await make(alice, { parent: team.id })
        const inner = await make(alice, { parent: mine.id })
        await server.jobs.idle()
        fill({ folder: team, count: 5_000, owner: bob, grant: null, reader: alice })
        const out = () => update(alice, ITEMS, mine.id, { parent: away.id })
        return { bob, inner, out }
    }

    test('moves when it holds none of them', async () => {
        const { out } = await crowded()
        await out()
    })

    test('stays when it holds one of them', async () => {
        const { bob, inner, out } = await crowded()
        await make(bob, { parent: inner.id })
        await expect(out()).rejects.toMatchObject({
            code: 'rejected',
            reason: 'folder_has_others_items',
        })
    })
})

describe('a file of another person below an attached folder', () => {
    test.each([
        ['few', 5],
        ['very many', 5_000],
    ])('keeps its folder in the tree, with %s rows of the owner', async (_name, others) => {
        const alice = await clients.signIn('member')
        const bob = await clients.signIn('member')
        const carol = await clients.signIn('member')
        const team = await make(alice)
        await insert(alice, SHARES, { id: newId(), item: team.id, user: bob.id, role: 'editor' })
        const theirs = await make(bob, { parent: team.id })
        const folder = await make(alice)
        const document = await make(alice, { parent: folder.id })
        const attached = await make(alice, { attached_to: document.id })
        await server.jobs.idle()
        await update(alice, ITEMS, theirs.id, { parent: attached.id })
        const target = await make(carol)
        await insert(carol, SHARES, {
            id: newId(),
            item: target.id,
            user: alice.id,
            role: 'editor',
        })
        await server.jobs.idle()
        fill({ folder: team, count: others, owner: bob, grant: null, reader: alice })

        await expect(update(alice, ITEMS, folder.id, { parent: target.id })).rejects.toMatchObject({
            code: 'rejected',
            reason: 'folder_has_others_items',
        })
    })
})
