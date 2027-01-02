// The trash, the restore and the delete for good. A test that must see the state before a job ran holds the job: a
// trigger in the database file makes the write of the job fail, and the clock of the server does not move to its retry
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import { createAuth, memoryStorage } from '@ferrobase/client/auth'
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
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import {
    foreignSharedTooOften,
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_TRASH,
    sharedTooOften,
} from '../shared/limits'
import { hiddenFaults } from '../tests/hidden-rows'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const ACCESS = 'drive/access'
const VERSIONS = 'drive/versions'
const STATES = 'drive/item_state'

// The items of which a job waits have a name that starts with `held`
const HOLD_MARKS = `CREATE TRIGGER held BEFORE UPDATE OF trashed_at ON drive_items WHEN NEW.name LIKE 'held%'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
const HOLD_SPREAD = `CREATE TRIGGER held BEFORE INSERT ON drive_access
    WHEN (SELECT name FROM drive_items WHERE id = NEW.item) LIKE 'held%'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
const HOLD_DELETE = `CREATE TRIGGER held BEFORE DELETE ON drive_items WHEN OLD.name LIKE 'held%'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
const HOLD_SHOW = `CREATE TRIGGER held BEFORE UPDATE OF hidden ON drive_access
    WHEN NEW.hidden = 0 AND (SELECT name FROM drive_items WHERE id = NEW.item) LIKE 'held%'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
// A second hold at the same time: the job of a move writes the item below the moved folder, and the move does not
const HOLD_CHILD = `CREATE TRIGGER held_child BEFORE UPDATE OF hidden ON drive_access
    WHEN (SELECT name FROM drive_items WHERE id = NEW.item) = 'moved child'
    BEGIN SELECT RAISE(ABORT, 'held'); END;
    CREATE TRIGGER held_child_marks BEFORE UPDATE OF trashed_at ON drive_items WHEN NEW.name = 'moved child'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
// The job of a restore, both of its writes
const HOLD_RESTORE = `${HOLD_MARKS}; ${HOLD_SHOW.replace('TRIGGER held', 'TRIGGER held_show')}`

const refused = (reason: string) => ({ code: 'rejected', reason })
const noItem = refused('no_such_item')
const inTrash = refused('parent_in_trash')

const temporary = mkdtempSync(join(tmpdir(), 'drive-trash-'))
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    vi.stubEnv('TMPDIR', temporary)
    server = await startCoreServer().finally(() => vi.unstubAllEnvs())
    clients = testClients(server)
    manager = await clients.signIn('owner')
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

async function hold(trigger: string) {
    await server.jobs.idle()
    database(db => db.exec(trigger))
    isHeld = true
}

/** Lets the held job run again: it waits for its retry on the clock of the server. */
async function release() {
    if (!isHeld) return
    database(db => {
        const found = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'held%'").all()
        for (const { name } of found) db.exec(`DROP TRIGGER ${name}`)
    })
    isHeld = false
    await server.jobs.drain({ withinMs: 120_000 })
}

// Each test ends with rows that agree with the tree
afterEach(async () => {
    await release()
    await server.jobs.idle()
    expect(hiddenFaults(temporary)).toEqual([])
})

const member = () => clients.signIn('member')

async function disable(user: SignedInClient) {
    const session = createAuth({
        url: server.url,
        storage: memoryStorage(),
        plainStorage: memoryStorage(),
    })
    await session.signIn('admin@tinycld.org', 'AdminPass1234!')
    await session.reauth({ password: 'AdminPass1234!' })
    user.connection.close()
    await session.admin.update(user.id, { disabled: true })
}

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

const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'editor', ...values })

const ids = async (user: SignedInClient) => (await rows(user, ITEMS)).map(row => row.id)

const rowOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, ITEMS)).find(row => row.id === item.id)

const trash = (user: SignedInClient, item: { id: string }) =>
    update(user, ITEMS, item.id, { trashed_at: Date.now() })
const restore = (user: SignedInClient, item: { id: string }) =>
    update(user, ITEMS, item.id, { trashed_at: null })

const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>
const deleteForever = (user: SignedInClient, item: { id: string }) =>
    call(user, 'drive.deleteForever', { item: item.id })

// A write of a version needs the role of `roleOn`: with no right the answer is `no_such_item`
const snapshot = (user: SignedInClient, item: { id: string }) =>
    call(user, 'drive.snapshot', { item: item.id, label: '' })

async function groupOf(...people: SignedInClient[]) {
    const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
    const seats: string[] = []
    for (const person of people) {
        const seat = { id: newId(), group_id: group.id, user: person.id }
        await insert(manager, 'group_members', seat)
        seats.push(seat.id)
    }
    return { id: group.id, seats }
}

/** Alice shares `top` with Bob (editor) and with the group of Carol. `folder` is in it, with a chain below. */
async function sharedTree() {
    const alice = await member()
    const bob = await member()
    const carol = await member()
    const group = await groupOf(carol)
    const top = await makeFolder(alice)
    const direct = await share(alice, top, { user: bob.id })
    await share(alice, top, { group_id: group.id, role: 'viewer' })
    const folder = await makeFolder(alice, { parent: top.id })
    const inner = await makeFolder(alice, { parent: folder.id, name: 'held inner' })
    const deep = await make(alice, { parent: inner.id, name: 'held deep' })
    return { alice, bob, carol, group, top, direct, folder, inner, deep }
}

type Tree = Awaited<ReturnType<typeof sharedTree>>

const marksOf = async (user: SignedInClient, ...items: { id: string }[]) => {
    const all = await rows(user, ITEMS)
    return items.map(item => {
        const row = all.find(found => found.id === item.id)
        if (!row) return 'gone'
        if (!row.trashed_at) return 'here'
        return row.trashed_root ? `in ${row.trashed_root}` : 'own'
    })
}

async function sees(user: SignedInClient, items: { id: string }[]) {
    const found = await ids(user)
    return items.map(item => found.includes(item.id))
}

describe('the trash of a folder', () => {
    test('a person who is not the owner of an item is refused at once at each depth, before the job ran', async () => {
        const { alice, bob, carol, top, folder, inner, deep } = await sharedTree()
        const dan = await member()
        await share(alice, deep, { user: dan.id })
        const ofBob = await make(bob, { parent: inner.id, name: 'held of Bob' })
        const all = [folder, inner, deep]
        expect(await sees(bob, all)).toEqual([true, true, true])
        expect(await sees(carol, all)).toEqual([true, true, true])
        expect(await sees(alice, [ofBob])).toEqual([true])
        await hold(HOLD_MARKS)

        await trash(alice, folder)

        // The job did not run
        expect(await marksOf(alice, folder, inner, deep)).toEqual(['own', 'here', 'here'])
        expect(await sees(bob, all)).toEqual([false, false, false])
        expect(await sees(carol, all)).toEqual([false, false, false])
        expect(await sees(dan, [deep])).toEqual([false])
        // The owner of the tree, on the item of another person
        expect(await sees(alice, [ofBob])).toEqual([false])
        expect(await sees(bob, [ofBob, top])).toEqual([true, true])
        for (const item of all) {
            await expect(snapshot(bob, item)).rejects.toMatchObject(noItem)
        }
        await expect(update(bob, ITEMS, deep.id, { name: 'No' })).rejects.toMatchObject(unseen)
        await expect(make(bob, { parent: inner.id })).rejects.toMatchObject(
            refused('no_such_folder')
        )

        await release()
        expect(await marksOf(alice, inner, deep)).toEqual([`in ${folder.id}`, `in ${folder.id}`])
        expect(await sees(bob, all)).toEqual([false, false, false])
    })

    test('the restore brings the files back, also in a list that is open', async () => {
        const { alice, bob, folder, inner, deep } = await sharedTree()
        const found = new Map<unknown, Row>()
        const add = (row: Row) => found.set(row.id, row)
        const end = alice.connection.subscribe(
            ITEMS,
            { where: null },
            {
                onSnapshot: all => all.forEach(add),
                onDelta: changed => changed.forEach(add),
                onInsert: add,
                onUpdate: add,
                onDelete: id => found.delete(id),
                onError: () => undefined,
            }
        )

        await trash(alice, folder)
        await server.jobs.idle()
        expect(await marksOf(alice, inner, deep)).toEqual([`in ${folder.id}`, `in ${folder.id}`])
        await untilPasses(() => expect(found.get(deep.id)?.trashed_root).toBe(folder.id))

        await restore(alice, folder)
        await server.jobs.idle()
        expect(await marksOf(alice, folder, inner, deep)).toEqual(['here', 'here', 'here'])
        await untilPasses(() => expect(found.get(deep.id)?.trashed_at).toBeNull())
        expect(await sees(bob, [folder, inner, deep])).toEqual([true, true, true])
        end()
    })

    test('a restore gives back the rights of before, and no more', async () => {
        const { alice, bob, carol, group, direct, folder, inner, deep } = await sharedTree()
        const dan = await member()
        const own = await share(alice, deep, { user: dan.id, role: 'viewer' })
        const early = await make(alice, { parent: folder.id })
        await trash(alice, early)
        await trash(alice, folder)
        await server.jobs.idle()

        await update(alice, SHARES, direct.id, { role: 'viewer' })
        await remove(alice, SHARES, own.id)
        await remove(manager, 'group_members', String(group.seats[0]))
        await restore(alice, folder)
        await server.jobs.idle()

        expect(await sees(bob, [folder, inner, deep, early])).toEqual([true, true, true, false])
        await expect(update(bob, ITEMS, deep.id, { name: 'No' })).rejects.toMatchObject(denied)
        expect(await sees(carol, [folder, deep])).toEqual([false, false])
        expect(await sees(dan, [deep])).toEqual([false])
        expect(await marksOf(alice, early)).toEqual(['own'])
    })

    test('a share made before the spread job ended is right after the restore', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        const file = await make(alice, { parent: folder.id, name: 'held file' })
        await hold(HOLD_SPREAD)
        const grant = await share(alice, folder, { user: bob.id })
        await trash(alice, folder)
        await release()
        expect(await sees(bob, [folder, file])).toEqual([false, false])
        const held = (await rows(alice, ACCESS)).filter(row => row.item === file.id)
        expect(held).toMatchObject([{ share: grant.id, hidden: true }])

        await restore(alice, folder)
        await server.jobs.idle()
        expect(await sees(bob, [folder, file])).toEqual([true, true])
    })

    test('an item that was in the trash before stays there after the restore of its folder', async () => {
        const { alice, bob, folder, inner, deep } = await sharedTree()
        await trash(alice, inner)
        await server.jobs.idle()
        await trash(alice, folder)
        await server.jobs.idle()
        await restore(alice, folder)
        await server.jobs.idle()
        expect(await marksOf(alice, folder, inner, deep)).toEqual(['here', 'own', `in ${inner.id}`])
        expect(await sees(bob, [folder, inner, deep])).toEqual([true, false, false])
    })

    const here = async ({ alice, bob, folder, inner, deep }: Tree) => {
        expect(await marksOf(alice, folder, inner, deep)).toEqual(['here', 'here', 'here'])
        expect(await sees(bob, [folder, inner, deep])).toEqual([true, true, true])
    }
    const gone = async ({ alice, bob, folder, inner, deep }: Tree) => {
        expect(await marksOf(alice, folder, inner, deep)).toEqual([
            'own',
            `in ${folder.id}`,
            `in ${folder.id}`,
        ])
        expect(await sees(bob, [folder, inner, deep])).toEqual([false, false, false])
    }

    test('a restore while the trash job waits ends with no mark', async () => {
        const tree = await sharedTree()
        await hold(HOLD_MARKS)
        await trash(tree.alice, tree.folder)
        await restore(tree.alice, tree.folder)
        await release()
        await here(tree)
    })

    test('a trash while the restore job waits ends in the trash', async () => {
        const tree = await sharedTree()
        await trash(tree.alice, tree.folder)
        await server.jobs.idle()
        await hold(HOLD_MARKS)
        await restore(tree.alice, tree.folder)
        // The top item at once, and the items below with the job
        expect(await sees(tree.bob, [tree.folder, tree.deep])).toEqual([true, false])
        await trash(tree.alice, tree.folder)
        expect(await sees(tree.bob, [tree.deep])).toEqual([false])
        await release()
        await gone(tree)
    })

    test.each([
        ['trash, restore, trash', 3, gone],
        ['trash, restore, trash, restore', 4, here],
    ])('%s with the jobs held ends in one state', async (_name, count, check) => {
        const tree = await sharedTree()
        await hold(HOLD_MARKS)
        for (let turn = 0; turn < count; turn += 1) {
            await (turn % 2 === 0 ? trash : restore)(tree.alice, tree.folder)
        }
        await release()
        await check(tree)
    })

    test('writes one entry in the audit log, for the folder', async () => {
        const { alice, folder } = await sharedTree()
        const entries = async () =>
            (await rows(manager, 'core/audit_logs')).filter(
                row =>
                    row.resource_type === ITEMS && row.actor === alice.id && row.verb === 'updated'
            )
        await trash(alice, folder)
        await server.jobs.idle()
        expect(await entries()).toMatchObject([{ resource_id: folder.id }])
    })
})

describe('a move while the restore job waits', () => {
    /** A restored folder of Alice in `top`, with a file and a folder that Dan has a share in. The items below wait. */
    async function restored(isMarked: boolean) {
        const tree = await sharedTree()
        const { alice, folder } = tree
        const dan = await member()
        const file = await make(alice, { parent: folder.id, name: 'moved file' })
        const holder = await makeFolder(alice, { parent: folder.id, name: 'moved folder' })
        const child = await make(alice, { parent: holder.id, name: 'moved child' })
        for (const item of [file, child]) await share(alice, item, { user: dan.id })
        await server.jobs.idle()
        // With no marks, the job of the trash did not reach the items before the restore
        if (!isMarked) await hold(HOLD_RESTORE)
        await trash(alice, folder)
        if (isMarked) await hold(HOLD_RESTORE)
        await restore(alice, folder)
        return { ...tree, dan, file, holder, child }
    }

    const cases = [true, false].flatMap(isMarked =>
        ['the restore job first', 'the move job first'].flatMap(order =>
            (['file', 'holder'] as const).flatMap(moved =>
                ['the root', 'the shared folder'].map(target => ({
                    isMarked,
                    order,
                    moved,
                    target,
                }))
            )
        )
    )

    test.each(cases)('shows a moved $moved in $target, $order, with marks: $isMarked', async ({
        isMarked,
        order,
        moved,
        target,
    }) => {
        const tree = await restored(isMarked)
        const { alice, bob, dan, top } = tree
        if (order === 'the restore job first') database(db => db.exec(HOLD_CHILD))
        const parent = target === 'the root' ? null : top.id
        await update(alice, ITEMS, tree[moved].id, { parent })
        // The moved item itself at once
        if (moved === 'file') expect(await sees(dan, [tree.file])).toEqual([true])
        await server.jobs.idle()

        await release()
        const item = moved === 'file' ? tree.file : tree.child
        expect(await sees(dan, [item])).toEqual([true])
        expect(await sees(bob, [item])).toEqual([target === 'the shared folder'])
    })

    test.each(['file', 'holder'] as const)('a trash of a %s after its move wins', async moved => {
        const tree = await restored(false)
        const { alice, dan, top } = tree
        await update(alice, ITEMS, tree[moved].id, { parent: top.id })
        await trash(alice, tree[moved])
        await release()
        const item = moved === 'file' ? tree.file : tree.child
        expect(await sees(dan, [item])).toEqual([false])
    })

    test('a full page of the job does not run two times', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        fill(alice.id, folder.id, 500, null)
        await server.jobs.idle()
        database(db =>
            db.exec(`CREATE TABLE runs (name TEXT);
                CREATE TRIGGER counted AFTER INSERT ON _jobs WHEN NEW.name LIKE '%mark-tree'
                BEGIN INSERT INTO runs VALUES (NEW.name); END`)
        )
        await trash(alice, folder)
        await server.jobs.idle()
        const runs = database(db => db.prepare('SELECT count(*) AS n FROM runs').get()?.n)
        database(db => db.exec('DROP TRIGGER counted; DROP TABLE runs'))
        // 501 items are three pages of 200
        expect(runs).toBe(3)
    })
})

describe('who uses the trash', () => {
    test('an editor puts a shared file in the trash and a viewer cannot; only an owner restores', async () => {
        const alice = await member()
        const editor = await member()
        const viewer = await member()
        const file = await make(alice)
        await share(alice, file, { user: editor.id })
        await share(alice, file, { user: viewer.id, role: 'viewer' })
        await expect(trash(viewer, file)).rejects.toMatchObject(denied)
        await trash(editor, file)
        expect(await marksOf(alice, file)).toEqual(['own'])
        expect(await sees(editor, [file])).toEqual([false])
        await expect(restore(editor, file)).rejects.toMatchObject(unseen)
        await expect(call(editor, 'drive.restore', { item: file.id })).rejects.toMatchObject(noItem)
        await restore(alice, file)
        expect(await sees(editor, [file])).toEqual([true])
    })

    test('the owner of the tree restores the folder of another person', async () => {
        const { alice, bob, carol, top } = await sharedTree()
        const ofBob = await makeFolder(bob, { parent: top.id })
        await trash(bob, ofBob)
        expect(await sees(alice, [ofBob])).toEqual([false])
        await expect(call(carol, 'drive.restore', { item: ofBob.id })).rejects.toMatchObject(noItem)
        await call(alice, 'drive.restore', { item: ofBob.id })
        expect(await marksOf(bob, ofBob)).toEqual(['here'])
        expect(await sees(alice, [ofBob])).toEqual([true])
    })

    test('no item, share or move goes into a folder in the trash', async () => {
        const { alice, folder, inner, deep } = await sharedTree()
        const other = await make(alice)
        const person = await member()
        await trash(alice, folder)
        for (const parent of [folder, inner]) {
            await expect(make(alice, { parent: parent.id })).rejects.toMatchObject(inTrash)
            await expect(
                update(alice, ITEMS, other.id, { parent: parent.id })
            ).rejects.toMatchObject(inTrash)
        }
        await expect(share(alice, deep, { user: person.id })).rejects.toMatchObject(
            refused('item_in_trash')
        )
    })

    test('a restore into a folder in the trash is refused, and with a new folder it works', async () => {
        const { alice, bob, top, folder, inner, deep } = await sharedTree()
        await trash(alice, folder)
        await server.jobs.idle()
        await expect(restore(alice, deep)).rejects.toMatchObject(inTrash)
        await expect(update(alice, ITEMS, deep.id, { parent: top.id })).rejects.toMatchObject(
            refused('item_in_trash')
        )
        await update(alice, ITEMS, inner.id, { parent: top.id, trashed_at: null })
        await server.jobs.idle()
        expect(await marksOf(alice, inner, deep)).toEqual(['here', 'here'])
        expect(await sees(bob, [inner, deep])).toEqual([true, true])
    })
})

describe('a name in the trash', () => {
    const nameOf = async (user: SignedInClient, item: { id: string }) =>
        (await rowOf(user, item))?.name

    test('is free for a new and for a moved item, and a restore gives a free name', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        const old = await make(alice, { name: 'report.pdf', parent: folder.id })
        await trash(alice, old)
        const made = await make(alice, { name: 'report.pdf', parent: folder.id })
        expect(made.name).toBe('report.pdf')
        await trash(alice, made)
        const outside = await make(alice, { name: 'report.pdf' })
        await update(alice, ITEMS, outside.id, { parent: folder.id })
        expect(await nameOf(alice, outside)).toBe('report.pdf')
        await restore(alice, old)
        await restore(alice, made)
        await server.jobs.idle()
        expect(await nameOf(alice, old)).toBe('report (1).pdf')
        expect(await nameOf(alice, made)).toBe('report (2).pdf')
    })

    test('the restore by the owner of the tree gives a free name too', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        await share(alice, folder, { user: bob.id })
        await server.jobs.idle()
        const ofBob = await make(bob, { name: 'plan.txt', parent: folder.id })
        await trash(bob, ofBob)
        await make(alice, { name: 'plan.txt', parent: folder.id })
        await call(alice, 'drive.restore', { item: ofBob.id })
        await server.jobs.idle()
        expect(await nameOf(bob, ofBob)).toBe('plan (1).txt')
    })
})

/** Items and their access rows, written to the database file: the write of each through the server takes too long. */
function fill(
    owner: string,
    folder: string,
    count: number,
    grant: string | null,
    // 1 for items below a folder that is in the trash
    hidden = 0
) {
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
            item.run(id, `File ${id}`, folder, owner)
            if (grant) right.run(newId(), id, hidden, grant)
        }
        db.exec('COMMIT')
    })
}

/** From the database: a list of the items of this user is longer than one read. */
const isTrashed = (item: { id: string }) =>
    database(db =>
        Boolean(
            db.prepare('SELECT trashed_at FROM drive_items WHERE id = ?').get(item.id)?.trashed_at
        )
    )

const exists = (item: { id: string }) =>
    database(db => Boolean(db.prepare('SELECT id FROM drive_items WHERE id = ?').get(item.id)))

const shown = (share: unknown) =>
    countOf('SELECT count(*) AS n FROM drive_access WHERE hidden = 0 AND share = ?', String(share))

/**
 * The user sees the item, which a write of it shows: the full list of these users is longer than one read. For a person
 * who may write it.
 */
const reads = (user: SignedInClient, item: { id: string }) =>
    update(user, ITEMS, item.id, { description: 'read' }).then(
        () => true,
        () => false
    )

describe('the restore of a large folder', () => {
    async function largeTrashed() {
        const { alice, bob, folder, direct, deep } = await sharedTree()
        const ofBob = await make(bob, { parent: folder.id, name: 'held of Bob' })
        await server.jobs.idle()
        await trash(alice, folder)
        await server.jobs.idle()
        fill(alice.id, folder.id, MOST_SHARED_IN_A_TRASH + 500, String(direct.id), 1)
        return { alice, bob, folder, direct, deep, ofBob }
    }

    test('shows more rows than the bound, and the top item at once', async () => {
        const { alice, bob, folder, direct, deep } = await largeTrashed()
        await hold(HOLD_SHOW)
        await restore(alice, folder)
        expect([await reads(alice, deep), await reads(bob, folder)]).toEqual([true, true])
        expect(shown(direct.id)).toBeLessThan(600)
        await release()
        // The top folder, the items of the tree and the filled ones
        expect(shown(direct.id)).toBeGreaterThan(MOST_SHARED_IN_A_TRASH + 500)
        expect([await reads(bob, deep), isTrashed(deep)]).toEqual([true, false])
    })

    test('a trash while it runs wins', async () => {
        const { alice, bob, folder, direct, ofBob } = await largeTrashed()
        await hold(HOLD_SHOW)
        await restore(alice, folder)
        // The owner of an item reads it before the job ran
        expect(await reads(bob, ofBob)).toBe(true)
        await trash(alice, folder)
        await release()
        // The top folder keeps the one row of its share
        expect(shown(direct.id)).toBe(1)
    })
})

describe('the restore of an attached image', () => {
    test('is refused while its document is in the trash', async () => {
        const alice = await member()
        const document = await make(alice)
        const image = await make(alice, { attached_to: document.id })
        await trash(alice, image)
        await trash(alice, document)
        await expect(call(alice, 'drive.restore', { item: image.id })).rejects.toMatchObject(
            inTrash
        )
        await expect(restore(alice, image)).rejects.toMatchObject(inTrash)
    })

    test('the owner of a document alone does not restore', async () => {
        const alice = await member()
        const bob = await member()
        const carol = await member()
        const folder = await makeFolder(alice)
        await share(alice, folder, { user: bob.id })
        await share(alice, folder, { user: carol.id })
        const document = await make(bob, { parent: folder.id })
        const image = await make(carol, { attached_to: document.id })
        await trash(carol, image)
        await expect(call(bob, 'drive.restore', { item: image.id })).rejects.toMatchObject(noItem)
    })
})

describe('the bound of the trash', () => {
    test('a folder with more shared items than the bound is refused', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        const grant = await share(alice, folder, { user: bob.id })
        // With the row of the folder, one row above the bound
        fill(alice.id, folder.id, MOST_SHARED_IN_A_TRASH, grant.id)
        await expect(trash(alice, folder)).rejects.toMatchObject({
            ...refused('too_many_shared_items'),
            message: sharedTooOften('trash', { moreThan: MOST_SHARED_IN_A_TRASH }),
        })
        expect(isTrashed(folder)).toBe(false)
    })

    test('a folder with no shared item has no such bound', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        fill(alice.id, folder.id, MOST_SHARED_IN_A_TRASH + 500, null)
        await trash(alice, folder)
        expect(isTrashed(folder)).toBe(true)
        await restore(alice, folder)
        expect(isTrashed(folder)).toBe(false)
    })
})

async function upload(user: SignedInClient, text: string): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
        body: text,
    })
    return ((await answer.json()) as { id: string }).id
}

const countOf = (sql: string, id: string) => database(db => Number(db.prepare(sql).get(id)?.n))

describe('the delete for good', () => {
    test('removes a folder of 1,000 files with versions, links, stars and stored files', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(alice)
        await share(alice, folder, { user: bob.id })
        const file = await upload(alice, 'stored')
        const kept = await insert(alice, ITEMS, itemOf(alice, { parent: folder.id, file, size: 6 }))
        await call(alice, 'drive.snapshot', { item: kept.id, label: 'one' })
        const version = (await rows(alice, VERSIONS)).find(row => row.item === kept.id)
        await insert(alice, STATES, {
            id: newId(),
            item: kept.id,
            user: alice.id,
            is_starred: true,
        })
        await server.records.create('drive/share_links', {
            token: newId().repeat(2),
            role: 'viewer',
            is_active: true,
            item: kept.id,
            created_by: alice.id,
            owner: alice.id,
        })
        fill(alice.id, folder.id, 1_000, null)
        await trash(alice, folder)
        await server.jobs.idle()

        await deleteForever(alice, folder)
        await server.jobs.idle()

        const left = [
            'SELECT count(*) AS n FROM drive_items WHERE owner = ?',
            'SELECT count(*) AS n FROM drive_versions WHERE owner = ?',
            'SELECT count(*) AS n FROM drive_share_links WHERE owner = ?',
            'SELECT count(*) AS n FROM drive_item_state WHERE user = ?',
        ].map(sql => countOf(sql, alice.id))
        expect(left).toEqual([0, 0, 0, 0])
        expect(countOf('SELECT count(*) AS n FROM drive_access WHERE user = ?', bob.id)).toBe(0)
        for (const stored of [file, version?.file]) {
            expect((await alice.fetch(`/api/files/${stored}`)).status).toBe(404)
        }
        const entries =
            "SELECT count(*) AS n FROM core_audit_logs WHERE verb = 'deleted' AND actor = ?"
        expect(countOf(entries, alice.id)).toBe(1_002)
    })

    test('keeps the item of another owner, in the root of that owner', async () => {
        const { alice, bob, carol, top, folder, inner } = await sharedTree()
        const ofBob = await makeFolder(bob, { parent: inner.id, name: 'Notes' })
        const child = await make(bob, { parent: ofBob.id })
        const ofAlice = await make(alice, { parent: ofBob.id })
        await makeFolder(bob, { name: 'Notes' })
        const dan = await member()
        await share(bob, ofBob, { user: dan.id })
        await server.jobs.idle()
        await trash(alice, folder)
        await server.jobs.idle()

        await deleteForever(alice, folder)
        await server.jobs.idle()

        expect(await marksOf(alice, folder, inner, ofAlice)).toEqual(['gone', 'gone', 'gone'])
        expect(await rowOf(bob, ofBob)).toMatchObject({
            parent: null,
            name: 'Notes (1)',
            trashed_at: null,
            trashed_root: null,
        })
        expect(await marksOf(bob, child)).toEqual(['here'])
        expect(await sees(dan, [ofBob, child])).toEqual([true, true])
        expect(await sees(alice, [ofBob, child, top])).toEqual([false, false, true])
        expect(await sees(carol, [ofBob, child])).toEqual([false, false])
    })

    test('is for the owner of the item or of the tree, and only in the trash', async () => {
        const { alice, bob, folder, deep } = await sharedTree()
        const answer = (user: SignedInClient, item: { id: string }) =>
            deleteForever(user, item).then(
                () => 'done',
                ({ code, reason, message }) => ({ code, reason, message })
            )
        const none = await answer(bob, { id: newId() })
        expect(none).toMatchObject(noItem)
        expect(await answer(bob, folder)).toEqual(none)
        expect(await answer(alice, folder)).toMatchObject(refused('not_in_trash'))
        await trash(alice, folder)
        expect(await answer(bob, folder)).toEqual(none)
        expect(await answer(alice, deep)).toBe('done')
        await server.jobs.idle()
        expect(await marksOf(alice, folder, deep)).toEqual(['own', 'gone'])
    })

    test('of a folder takes the items of its owner that are in the trash on their own', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        const lone = await make(alice, { parent: folder.id })
        await trash(alice, lone)
        await trash(alice, folder)
        await server.jobs.idle()

        await deleteForever(alice, folder)
        await server.jobs.idle()

        expect(await marksOf(alice, folder, lone)).toEqual(['gone', 'gone'])
    })

    // The value 1 of `trashed_at` marks a WebDAV copy that runs, which only the server sets
    test('refuses a copy that runs and its items, as an item that is not in the trash', async () => {
        const alice = await member()
        const mark = { is_folder: true, trashed_at: 1 }
        const copy = itemOf(alice, mark)
        await server.records.create(ITEMS, copy)
        const child = itemOf(alice, { parent: copy.id })
        await server.records.create(ITEMS, child)
        const notInTrash = refused('not_in_trash')
        await expect(call(alice, 'drive.restore', { item: copy.id })).rejects.toMatchObject(
            notInTrash
        )
        for (const item of [copy, child]) {
            await expect(deleteForever(alice, item)).rejects.toMatchObject(notInTrash)
        }
        await server.jobs.idle()
        expect((await server.records.get(ITEMS, copy.id))?.trashed_at).toBe(1)
        expect(await server.records.get(ITEMS, child.id)).not.toBeNull()
    })

    // Only the roll back of a WebDAV copy deletes a row, as a session of the kind `server` (`dav.test.ts`)
    test('no client deletes a row, also not one with the mark of a copy', async () => {
        const alice = await member()
        const bob = await member()
        const copy = itemOf(alice, { trashed_at: 1 })
        await server.records.create(ITEMS, copy)
        const normal = await make(alice)
        const trashed = await make(alice)
        await trash(alice, trashed)
        for (const item of [copy, normal, trashed]) {
            await expect(remove(alice, ITEMS, item.id)).rejects.toMatchObject(denied)
        }
        await expect(remove(bob, ITEMS, copy.id)).rejects.toMatchObject(unseen)
        await server.jobs.idle()
        for (const item of [copy, normal, trashed]) expect(exists(item)).toBe(true)
    })

    // `dav` does not roll back the copy of a user who is disabled (`restart.test.ts`), or of one with no full access now
    test('the job of each night deletes the rows of a copy that is older than a day', async () => {
        const alice = await member()
        const day = 24 * 60 * 60 * 1000
        // The time of the server, which is ahead after a test that moved its clock
        const probe = await make(alice)
        const now = Number((await server.records.get(ITEMS, probe.id))?.created_at)
        const old = { trashed_at: 1, created_at: now - day - 60_000 }
        const folder = itemOf(alice, { is_folder: true, ...old })
        await server.records.create(ITEMS, folder)
        const file = await upload(alice, 'copied')
        const child = itemOf(alice, { parent: folder.id, file, size: 6, ...old })
        await server.records.create(ITEMS, child)
        const young = itemOf(alice, { trashed_at: 1, created_at: now - day + 60_000 })
        await server.records.create(ITEMS, young)
        const trashed = await make(alice)
        await trash(alice, trashed)
        await disable(alice)

        await server.cron.run('drive', 'drive.sweep-copies')
        await server.jobs.idle()

        expect([folder, child, young, trashed].map(exists)).toEqual([false, false, true, true])
        expect(countOf('SELECT count(*) AS n FROM _file_refs WHERE record = ?', child.id)).toBe(0)
    })

    test('the owner of a document deletes an attached image with no trash, its editor not', async () => {
        const alice = await member()
        const bob = await member()
        const document = await make(alice)
        await share(alice, document, { user: bob.id })
        const image = await make(bob, { attached_to: document.id })
        // The editor owns the image, but not the document
        await expect(deleteForever(bob, image)).rejects.toMatchObject(refused('not_in_trash'))
        await deleteForever(alice, image)
        await server.jobs.idle()
        expect(await marksOf(bob, image)).toEqual(['gone'])
    })

    test('an item that its owner put in the trash stays there when it goes to the root', async () => {
        const { alice, bob, folder } = await sharedTree()
        const dan = await member()
        const lone = await make(bob, { parent: folder.id })
        const ofBob = await makeFolder(bob, { parent: folder.id })
        const old = await makeFolder(bob, { parent: ofBob.id })
        const under = await make(bob, { parent: old.id })
        for (const item of [lone, ofBob, old]) await share(bob, item, { user: dan.id })
        await server.jobs.idle()
        await trash(bob, lone)
        await trash(bob, old)
        await server.jobs.idle()
        await trash(alice, folder)
        await server.jobs.idle()

        await deleteForever(alice, folder)
        await server.jobs.idle()

        expect(await marksOf(bob, lone, ofBob, old, under)).toEqual([
            'own',
            'here',
            'own',
            `in ${old.id}`,
        ])
        expect(await sees(dan, [lone, ofBob, old, under])).toEqual([false, true, false, false])
    })

    /** Bob has a folder in the folder of Alice, with more rights below it than one move can take away. */
    async function largeForeign() {
        const { alice, bob, top } = await sharedTree()
        const folder = await makeFolder(alice, { parent: top.id })
        const own = await make(alice, { parent: folder.id, name: 'held own' })
        const large = await makeFolder(bob, { parent: folder.id })
        const grant = (await rows(alice, SHARES)).find(row => row.item === top.id)
        await server.jobs.idle()
        await trash(alice, folder)
        await server.jobs.idle()
        const fillLarge = (count: number) => fill(bob.id, large.id, count, String(grant?.id), 1)
        const grow = () => fillLarge(MOST_SHARED_IN_A_MOVE + 1)
        return { alice, bob, folder, own, large, grow, fillLarge }
    }

    test('a folder of another owner at the bound is moved, and the delete goes on', async () => {
        const { alice, folder, own, large, fillLarge } = await largeForeign()
        // The rows of the folder itself go in the move too
        const held = countOf('SELECT count(*) AS n FROM drive_access WHERE item = ?', large.id)
        fillLarge(MOST_SHARED_IN_A_MOVE - held)
        await deleteForever(alice, folder)
        await server.jobs.idle()
        expect([exists(folder), exists(own), exists(large)]).toEqual([false, false, true])
    })

    test('a folder of another owner that is too large stops the delete before it starts', async () => {
        const { alice, folder, own, grow } = await largeForeign()
        grow()
        await expect(deleteForever(alice, folder)).rejects.toMatchObject({
            ...refused('too_many_shared_items'),
            message: foreignSharedTooOften,
        })
        await server.jobs.idle()
        expect([isTrashed(folder), exists(own)]).toEqual([true, true])
    })

    test('a folder of another owner that grew too large stops the job, and the rest can be restored', async () => {
        const { alice, folder, large, grow } = await largeForeign()
        await hold(HOLD_DELETE)
        await deleteForever(alice, folder)
        grow()
        await release()
        expect([isTrashed(folder), exists(large)]).toEqual([true, true])
        const { jobs } = await server.jobs.list()
        expect(jobs.filter(job => job.name === 'drive.delete-tree')).toEqual([])
        const stops =
            "SELECT count(*) AS n FROM core_audit_logs WHERE resource_id = ? AND verb = 'updated' AND metadata LIKE '%too_many_shared_items%'"
        expect(countOf(stops, large.id)).toBe(1)
        await restore(alice, folder)
        expect(isTrashed(folder)).toBe(false)
    })

    /** Bob has a folder in the tree of Alice, and it is in the trash. Alice deletes it, and the job waits. */
    async function heldDelete() {
        const { alice, bob, top } = await sharedTree()
        const ofBob = await makeFolder(bob, { parent: top.id })
        const file = await make(bob, { parent: ofBob.id, name: 'held file' })
        const below = await make(bob, { parent: ofBob.id, name: 'held below' })
        await trash(bob, ofBob)
        await server.jobs.idle()
        await hold(HOLD_DELETE)
        await call(alice, 'drive.deleteForever', { item: ofBob.id })
        return { alice, bob, ofBob, file, below }
    }

    const kept = async ({ bob, ofBob, file, below }: Awaited<ReturnType<typeof heldDelete>>) =>
        expect(await marksOf(bob, ofBob, file, below)).toEqual([
            'own',
            `in ${ofBob.id}`,
            `in ${ofBob.id}`,
        ])

    test('stops when the person who started it is disabled', async () => {
        const held = await heldDelete()
        await disable(held.alice)
        await release()
        await kept(held)
    })

    test('stops when that person loses the tree, and what is left can be restored', async () => {
        const held = await heldDelete()
        const { bob, ofBob, file, below } = held
        await update(bob, ITEMS, ofBob.id, { parent: null })
        await release()
        await kept(held)
        await restore(bob, ofBob)
        await server.jobs.idle()
        expect(await marksOf(bob, ofBob, file, below)).toEqual(['here', 'here', 'here'])
    })

    test('stops when the item is no longer in the trash', async () => {
        const { bob, ofBob, file, below } = await heldDelete()
        await restore(bob, ofBob)
        await release()
        expect(await marksOf(bob, ofBob, file, below)).toEqual(['here', 'here', 'here'])
    })
})
