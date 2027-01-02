// The access of a full tree: a new share of a folder, and moves. A test holds a job with a trigger in the database file
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { MOST_SHARED_IN_A_MOVE, sharedTooOften } from '../shared/limits'
import { hiddenFaults, orphanRows } from '../tests/hidden-rows'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const ACCESS = 'drive/access'

// The items of which the job waits have a name that starts with `held`
const HOLD_SPREAD = `CREATE TRIGGER held BEFORE INSERT ON drive_access
    WHEN (SELECT name FROM drive_items WHERE id = NEW.item) LIKE 'held%'
    BEGIN SELECT RAISE(ABORT, 'held'); END`

const refused = (reason: string) => ({ code: 'rejected', reason })

const temporary = mkdtempSync(join(tmpdir(), 'drive-spread-'))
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

let isHeld = false

async function hold() {
    await server.jobs.idle()
    database(db => db.exec(HOLD_SPREAD))
    isHeld = true
}

async function release() {
    if (!isHeld) return
    database(db => db.exec('DROP TRIGGER held'))
    isHeld = false
    await server.jobs.drain({ withinMs: 120_000 })
}

// Each test ends with rows that agree with the tree
afterEach(async () => {
    await release()
    await server.jobs.idle()
    expect(hiddenFaults(temporary)).toEqual([])
    expect(orphanRows(temporary)).toEqual([])
})

const member = () => clients.signIn('member')

const itemOf = (owner: { id: string }, values: Row = {}): Row & { id: string } => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})
const make = (user: SignedInClient, values: Row = {}) => insert(user, ITEMS, itemOf(user, values))
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    make(user, { is_folder: true, ...values })

async function makeMany(user: SignedInClient, parent: string, count: number) {
    const all = Array.from({ length: count }, () => itemOf(user, { parent }))
    for (let at = 0; at < all.length; at += 100) {
        await user.connection.write(
            all.slice(at, at + 100).map(row => ({ op: 'insert' as const, collection: ITEMS, row }))
        )
    }
    return all
}

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'editor', ...values })

async function sees(user: SignedInClient, items: { id: string }[]) {
    const found = (await rows(user, ITEMS)).map(row => row.id)
    return items.map(item => found.includes(item.id))
}

const spreadAt = async (user: SignedInClient, grant: { id: string }) =>
    (await rows(user, SHARES)).find(row => row.id === grant.id)?.spread_at

const move = (user: SignedInClient, item: { id: string }, parent: { id: string } | null) =>
    update(user, ITEMS, item.id, { parent: parent?.id ?? null })

/** `folder` of Alice has `inner`, and that has the file `deep`. */
async function tree() {
    const alice = await member()
    const bob = await member()
    const folder = await makeFolder(alice)
    const inner = await makeFolder(alice, { parent: folder.id, name: 'held inner' })
    const deep = await make(alice, { parent: inner.id, name: 'held deep' })
    return { alice, bob, folder, inner, deep }
}

test('a share on a folder gives each file below it, and says when it is done', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    const many = await makeMany(alice, inner.id, 450)
    await hold()
    const grant = await share(alice, folder, { user: bob.id })
    expect(await sees(bob, [folder, inner, deep])).toEqual([true, false, false])
    expect(await spreadAt(alice, grant)).toBeNull()

    await release()
    expect(await sees(bob, [folder, inner, deep, ...many])).not.toContain(false)
    expect(await spreadAt(alice, grant)).toBeGreaterThan(0)
    const held = (await rows(alice, ACCESS)).filter(row => row.share === grant.id)
    expect(held).toHaveLength(453)
})

test('a share with no item below is done at once, and no client writes the mark', async () => {
    const { alice, bob, deep } = await tree()
    const grant = await share(alice, deep, { user: bob.id })
    expect(await spreadAt(alice, grant)).toBeGreaterThan(0)
    await expect(update(alice, SHARES, grant.id, { spread_at: 1 })).rejects.toMatchObject(denied)
})

test('the end and a lower role of a share change the full tree at once', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    const grant = await share(alice, folder, { user: bob.id })
    await server.jobs.idle()
    await update(alice, SHARES, grant.id, { role: 'viewer' })
    await expect(update(bob, ITEMS, deep.id, { name: 'No' })).rejects.toMatchObject(denied)
    await remove(alice, SHARES, grant.id)
    expect(await sees(bob, [folder, inner, deep])).toEqual([false, false, false])
})

test('a folder that leaves a shared folder takes its files with it at once', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    const carol = await member()
    await share(alice, folder, { user: bob.id })
    await share(alice, deep, { user: carol.id })
    await server.jobs.idle()
    await hold()
    await move(alice, inner, null)
    expect(await sees(bob, [folder, inner, deep])).toEqual([true, false, false])
    // A share inside the moved folder stays
    expect(await sees(carol, [deep])).toEqual([true])
})

test('a move inside a shared folder keeps the access at once', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    await share(alice, folder, { user: bob.id })
    const other = await makeFolder(alice, { parent: folder.id })
    await server.jobs.idle()
    await hold()
    await move(bob, inner, other)
    expect(await sees(bob, [inner, deep])).toEqual([true, true])
})

test('a folder that comes into a shared folder gives its files', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    const shared = await makeFolder(alice)
    await share(alice, shared, { user: bob.id })
    const found = new Set<unknown>()
    const end = bob.connection.subscribe(
        ITEMS,
        { where: null },
        {
            onSnapshot: all => {
                for (const row of all) found.add(row.id)
            },
            onDelta: (changed, deletes) => {
                for (const row of changed) found.add(row.id)
                for (const id of deletes) found.delete(id)
            },
            onInsert: row => found.add(row.id),
            onUpdate: row => found.add(row.id),
            onDelete: id => found.delete(id),
            onError: () => undefined,
        }
    )
    await move(alice, folder, shared)
    await server.jobs.idle()
    expect(await sees(bob, [folder, inner, deep])).toEqual([true, true, true])
    await untilPasses(() => expect([...found]).toContain(deep.id))

    await move(alice, folder, null)
    await untilPasses(() => expect([...found]).not.toContain(deep.id))
    end()
})

test('an item that was moved out while the job ran gets no right', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    await hold()
    await share(alice, folder, { user: bob.id })
    await move(alice, inner, null)
    await release()
    expect(await sees(bob, [folder, inner, deep])).toEqual([true, false, false])
})

test('two moves one after the other give the access of the last place', async () => {
    const { alice, bob, folder, inner, deep } = await tree()
    const carol = await member()
    const first = await makeFolder(alice)
    const second = await makeFolder(alice)
    await share(alice, first, { user: bob.id })
    await share(alice, second, { user: carol.id })
    await hold()
    await move(alice, folder, first)
    await move(alice, folder, second)
    await release()
    expect(await sees(bob, [folder, inner, deep])).toEqual([false, false, false])
    expect(await sees(carol, [folder, inner, deep])).toEqual([true, true, true])
})

test('a folder of another person that its owner moves out leaves the owner of the tree', async () => {
    const { alice, bob, folder } = await tree()
    await share(alice, folder, { user: bob.id })
    const ofBob = await makeFolder(bob, { parent: folder.id })
    const file = await make(bob, { parent: ofBob.id })
    await move(bob, ofBob, null)
    expect(await sees(alice, [ofBob, file])).toEqual([false, false])
})

test('a move that takes more rights away than the bound is refused', async () => {
    const { alice, bob, folder, inner } = await tree()
    const grant = await share(alice, folder, { user: bob.id })
    await server.jobs.idle()
    database(db => {
        db.exec('BEGIN IMMEDIATE')
        const item = db.prepare(
            'INSERT INTO drive_items (id, name, is_folder, parent, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
        )
        const right = db.prepare(
            `INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, 'editor', 1)`
        )
        for (let at = 0; at < MOST_SHARED_IN_A_MOVE; at += 1) {
            const id = newId()
            item.run(id, `File ${id}`, inner.id, alice.id)
            right.run(newId(), id, grant.id, bob.id)
        }
        db.exec('COMMIT')
    })
    await expect(move(alice, inner, null)).rejects.toMatchObject({
        ...refused('too_many_shared_items'),
        message: sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_MOVE }),
    })
})

/** A folder at `depth` below a folder that `people` persons have a share on. */
async function deepShared(depth: number, people: number) {
    const alice = await member()
    let folder = await makeFolder(alice)
    const grants: Row[] = []
    for (let person = 0; person < people; person += 1) {
        grants.push(await share(alice, folder, { user: (await member()).id }))
    }
    for (let level = 1; level < depth; level += 1) {
        folder = await makeFolder(alice, { parent: folder.id })
    }
    await server.jobs.idle()
    return { alice, folder, grants }
}

const rightsOf = (share: unknown) =>
    database(db =>
        Number(
            db
                .prepare('SELECT count(*) AS n FROM drive_access WHERE share = ? AND can_write = 1')
                .get(String(share))?.n
        )
    )

test.each([
    [200, 3, 2],
    [100, 5, 40],
])('%i new items in one write, %i shares, depth %i', async (count, people, depth) => {
    const { alice, folder, grants } = await deepShared(depth, people)
    const items = Array.from({ length: count }, () => itemOf(alice, { parent: folder.id }))
    const start = performance.now()
    await alice.connection.write(
        items.map(row => ({ op: 'insert' as const, collection: ITEMS, row }))
    )
    process.stdout.write(`batch ${count}/${people}/${depth}: ${performance.now() - start} ms\n`)
    // Each level down to the folder, and the new items
    expect(grants.map(grant => rightsOf(grant.id))).toEqual(grants.map(() => depth + count))
})

// The job of a spread gives `inner` and what is in it their rows in its first page of 200, and `late` in its second one,
// which is held. The page goes by depth, then by the order of the creates
const FILES = { deepInFirstPage: 150, deepInSecondPage: 198 }

interface Spread {
    mine: SignedInClient
    folder: Row & { id: string }
    /** `parent` or `attached_to`: how `deep` is below `inner` */
    link?: string
    files?: number
}

/** `folder` gets `inner` with `deep` below it, and `late` two levels below. */
async function paged({ mine, folder, link = 'parent', files = FILES.deepInFirstPage }: Spread) {
    const inner = await make(mine, { parent: folder.id, is_folder: link === 'parent' })
    const deep = await make(mine, { [link]: inner.id })
    const holder = await makeFolder(mine, { parent: folder.id })
    await makeMany(mine, folder.id, files)
    await makeMany(mine, holder.id, FILES.deepInSecondPage - files - 1)
    const late = await makeFolder(mine, { parent: holder.id, name: 'held late' })
    await server.jobs.idle()
    return { inner, deep, late }
}

const rowsOf = (item: { id: string }) =>
    database(db =>
        Number(db.prepare('SELECT count(*) AS n FROM drive_access WHERE item = ?').get(item.id)?.n)
    )

describe('a move below a folder that a spread has not reached', () => {
    /** Alice shares `folder` with Bob, or moves it into a folder that Bob has a share on. The job waits before `late`. */
    async function waiting(how: 'share' | 'move', options: { link?: string; files?: number } = {}) {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        const below = await paged({ mine: alice, folder, ...options })
        const top = how === 'share' ? folder : await makeFolder(alice)
        const grant = { id: newId() }
        const give = () =>
            insert(alice, SHARES, { ...grant, item: top.id, user: bob.id, role: 'editor' })
        if (how === 'move') await give()
        await server.jobs.idle()
        await hold()
        if (how === 'share') await give()
        else await move(alice, folder, top)
        await untilPasses(() => expect(rowsOf(below.inner)).toBe(1))
        expect(rowsOf(below.late)).toBe(0)
        return { alice, bob, folder, top, grant, ...below }
    }

    const cases = [
        ['share', 'parent', FILES.deepInFirstPage],
        ['share', 'parent', FILES.deepInSecondPage],
        ['share', 'attached_to', FILES.deepInFirstPage],
        ['move', 'parent', FILES.deepInFirstPage],
        ['move', 'parent', FILES.deepInSecondPage],
    ] as const

    test.each(
        cases
    )('a right of a %s is gone when that folder leaves (%s, %i files)', async (how, link, files) => {
        const { alice, bob, inner, deep, late } = await waiting(how, { link, files })
        await move(alice, inner, late)
        await move(alice, late, null)
        expect(await sees(bob, [late, inner, deep])).toEqual([false, false, false])
        await release()
        expect(await sees(bob, [late, inner, deep])).toEqual([false, false, false])
    })

    test.each(
        cases
    )('the job of a %s gives back what the move took (%s, %i files)', async (how, link, files) => {
        const { alice, bob, inner, deep, late } = await waiting(how, { link, files })
        await move(alice, inner, late)
        await release()
        expect(await sees(bob, [late, inner, deep])).toEqual([true, true, true])
    })

    test.each([
        'a lower role of the share',
        'the end of the share',
    ])('%s between the two moves', async change => {
        const { alice, bob, grant, inner, deep, late } = await waiting('share')
        await move(alice, inner, late)
        if (change === 'the end of the share') await remove(alice, SHARES, grant.id)
        else await update(alice, SHARES, grant.id, { role: 'viewer' })
        await move(alice, late, null)
        await release()
        expect(await sees(bob, [late, inner, deep])).toEqual([false, false, false])
    })

    test.each([
        'parent',
        'attached_to',
    ])('the row of the owner of the tree goes with the folder (%s)', async link => {
        const alice = await member()
        const bob = await member()
        const top = await makeFolder(alice)
        await share(alice, top, { user: bob.id })
        const mine = await makeFolder(bob)
        const { inner, deep, late } = await paged({ mine: bob, folder: mine, link })
        await hold()
        await move(bob, mine, top)
        // The rows of Alice, as the owner of the tree, and of the share of Bob
        await untilPasses(() => expect(rowsOf(inner)).toBe(2))
        expect(rowsOf(late)).toBe(0)
        await move(bob, inner, late)
        await move(bob, late, null)
        expect(await sees(alice, [late, inner, deep])).toEqual([false, false, false])
        await release()
        expect(await sees(alice, [late, inner, deep])).toEqual([false, false, false])
    })
})

const shareRow = (item: { id: string }, user: { id: string }, role = 'editor') => ({
    id: newId(),
    item: item.id,
    user: user.id,
    role,
})

const accessOf = (item: { id: string }) =>
    database(db =>
        db
            .prepare(
                'SELECT share, role, can_write, hidden FROM drive_access WHERE item = ? ORDER BY share'
            )
            .all(item.id)
            .map(row => ({ ...row }))
    )

const inOrder = <T>(ops: T[], isReversed: boolean) => (isReversed ? [...ops].reverse() : ops)

// The two collections of one write have their `beforeCommit` hooks apart, so a share can be decided before the tree of
// the write is complete
describe.each([
    ['the share first', false],
    ['the share last', true],
])('a share and a write of the tree in one write, %s', (_name, isReversed) => {
    async function parts() {
        const alice = await member()
        const bob = await member()
        const shared = await makeFolder(alice)
        return { alice, bob, shared, grant: shareRow(shared, bob) }
    }

    test('a folder that moves into the shared folder gives its files', async () => {
        const { alice, bob, shared, grant } = await parts()
        const moved = await makeFolder(alice)
        const child = await make(alice, { parent: moved.id })
        await alice.connection.write(
            inOrder(
                [
                    { op: 'insert' as const, collection: SHARES, row: grant },
                    {
                        op: 'update' as const,
                        collection: ITEMS,
                        id: moved.id,
                        set: { parent: shared.id },
                    },
                ],
                isReversed
            )
        )
        await server.jobs.drain({ withinMs: 120_000 })
        expect(await sees(bob, [shared, moved, child])).toEqual([true, true, true])
        expect(await spreadAt(alice, grant)).toBeGreaterThan(0)
    })

    test('a new file in the shared folder is there', async () => {
        const { alice, bob, shared, grant } = await parts()
        const file = itemOf(alice, { parent: shared.id })
        await alice.connection.write(
            inOrder(
                [
                    { op: 'insert' as const, collection: SHARES, row: grant },
                    { op: 'insert' as const, collection: ITEMS, row: file },
                ],
                isReversed
            )
        )
        await server.jobs.drain({ withinMs: 120_000 })
        expect(await sees(bob, [shared, file])).toEqual([true, true])
        expect(await spreadAt(alice, grant)).toBeGreaterThan(0)
    })

    test('a new file takes the new role of the share', async () => {
        const { alice, shared, grant } = await parts()
        await insert(alice, SHARES, grant)
        const file = itemOf(alice, { parent: shared.id })
        await alice.connection.write(
            inOrder(
                [
                    {
                        op: 'update' as const,
                        collection: SHARES,
                        id: grant.id,
                        set: { role: 'viewer' },
                    },
                    { op: 'insert' as const, collection: ITEMS, row: file },
                ],
                isReversed
            )
        )
        await server.jobs.idle()
        expect(accessOf(file)).toEqual([
            { share: grant.id, role: 'viewer', can_write: 0, hidden: 0 },
        ])
    })

    test('a folder that moves in when the share ends gets no right', async () => {
        const { alice, bob, shared, grant } = await parts()
        await insert(alice, SHARES, grant)
        const moved = await makeFolder(alice)
        const child = await make(alice, { parent: moved.id })
        await server.jobs.idle()
        await alice.connection.write(
            inOrder(
                [
                    { op: 'delete' as const, collection: SHARES, id: grant.id },
                    {
                        op: 'update' as const,
                        collection: ITEMS,
                        id: moved.id,
                        set: { parent: shared.id },
                    },
                ],
                isReversed
            )
        )
        await server.jobs.drain({ withinMs: 120_000 })
        expect([shared, moved, child].flatMap(accessOf)).toEqual([])
        expect(await sees(bob, [shared, moved, child])).toEqual([false, false, false])
    })
})

// Such a share gives its own role. Each writer of the rows must reach its row
describe('a share on an attached file itself', () => {
    async function attached() {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        const document = await make(alice, { parent: folder.id })
        const image = await make(alice, { attached_to: document.id })
        const grant = shareRow(image, bob)
        await insert(alice, SHARES, grant)
        await server.jobs.idle()
        const row = (role: string, hidden = 0) => ({
            share: grant.id,
            role,
            can_write: role === 'editor' ? 1 : 0,
            hidden,
        })
        const write = () => update(bob, ITEMS, image.id, { description: newId() })
        return { alice, bob, folder, document, image, grant, row, write }
    }

    test('takes a lower and a higher role of the share', async () => {
        const { alice, image, grant, row, write } = await attached()
        await write()
        await update(alice, SHARES, grant.id, { role: 'viewer' })
        expect(accessOf(image)).toEqual([row('viewer')])
        await expect(write()).rejects.toMatchObject(denied)
        await update(alice, SHARES, grant.id, { role: 'editor' })
        expect(accessOf(image)).toEqual([row('editor')])
        await write()
    })

    test('keeps its role when a spread comes over it', async () => {
        const { alice, folder, image, row } = await attached()
        const carol = await member()
        const above = await share(alice, folder, { user: carol.id })
        await server.jobs.idle()
        expect(accessOf(image)).toEqual(
            expect.arrayContaining([
                row('editor'),
                { share: above.id, role: 'viewer', can_write: 0, hidden: 0 },
            ])
        )
        expect(accessOf(image)).toHaveLength(2)
    })

    test.each([
        'image',
        'document',
        'folder',
    ] as const)('is hidden and shown with the trash of the %s', async which => {
        const found = await attached()
        const { alice, image, row } = found
        const item = found[which]
        await update(alice, ITEMS, item.id, { trashed_at: Date.now() })
        await server.jobs.idle()
        expect(accessOf(image)).toEqual([row('editor', 1)])
        await update(alice, ITEMS, item.id, { trashed_at: null })
        await server.jobs.idle()
        expect(accessOf(image)).toEqual([row('editor')])
    })

    test('stays when its document moves', async () => {
        const { alice, document, image, row } = await attached()
        const other = await makeFolder(alice)
        await update(alice, ITEMS, document.id, { parent: other.id })
        await server.jobs.idle()
        expect(accessOf(image)).toEqual([row('editor')])
    })

    test('ends with the share', async () => {
        const { alice, image, grant } = await attached()
        await remove(alice, SHARES, grant.id)
        expect(accessOf(image)).toEqual([])
    })
})
