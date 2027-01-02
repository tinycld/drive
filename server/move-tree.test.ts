// `drive.moveTree`: a move or a move to the trash of a selection in one transaction. The tests of its bounds are in
// `bounds.test.ts`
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
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { tooManyItems } from '../shared/limits'

const ITEMS = 'drive/items'

const temporary = mkdtempSync(join(tmpdir(), 'drive-move-tree-'))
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

const rows = (sql: string) => database(db => db.prepare(sql).all()) as Row[]

/** All that a write of this function can change. */
const state = () =>
    JSON.stringify([
        rows('SELECT id, parent, trashed_at, _version FROM drive_items ORDER BY id'),
        rows('SELECT item, share, user, role, hidden FROM drive_access ORDER BY item, share, user'),
    ])

const marks = () => rows('SELECT * FROM drive_tree_marks')

/** A mark that stayed: no code can make one, because each one goes with its transaction. */
const leaveMark = (item: Row, values: Row) =>
    database(db =>
        db
            .prepare(
                'INSERT INTO drive_tree_marks (id, item, parent, old_parent, trashed_at) VALUES (?, ?, ?, ?, ?)'
            )
            .run(
                newId(),
                String(item.id),
                String(values.parent ?? ''),
                String(values.old_parent ?? ''),
                values.trashed_at === undefined ? null : Number(values.trashed_at)
            )
    )

/** The rows of a person on the items: '1' for a hidden one. */
const rightsOf = (user: SignedInClient, ...items: { id: string }[]) =>
    items.map(item =>
        rows(
            `SELECT hidden FROM drive_access WHERE user = '${user.id}' AND item = '${String(item.id)}'`
        ).map(row => Number(row.hidden))
    )

const make = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, {
        id: newId(),
        name: `File ${newId()}`,
        is_folder: true,
        owner: user.id,
        ...values,
    })

const share = (
    user: SignedInClient,
    item: { id: string },
    reader: SignedInClient,
    role = 'editor'
) => insert(user, 'drive/shares', { id: newId(), item: item.id, user: reader.id, role })

const move = (user: SignedInClient, items: { id: string }[], parent: { id: string } | null) =>
    user.connection.call('drive.moveTree', {
        items: items.map(item => item.id),
        write: 'move',
        parent: parent?.id ?? null,
    })

const trash = (user: SignedInClient, items: { id: string }[]) =>
    user.connection.call('drive.moveTree', { items: items.map(item => item.id), write: 'trash' })

/** Alice's folder that Bob edits, with two folders and a file in each. */
async function shared() {
    const alice = await clients.signIn('member')
    const bob = await clients.signIn('member')
    const folder = await make(alice)
    await share(alice, folder, bob)
    const one = await make(alice, { parent: folder.id })
    const two = await make(alice, { parent: folder.id })
    const inOne = await make(alice, { parent: one.id })
    const inTwo = await make(alice, { parent: two.id })
    await server.jobs.idle()
    return { alice, bob, folder, one, two, inOne, inTwo }
}

describe('a move of a selection', () => {
    test('takes the rights of each item and of all below it away', async () => {
        const { alice, bob, one, two, inOne, inTwo } = await shared()
        await move(alice, [one, two], null)
        expect(rightsOf(bob, one, two, inOne, inTwo)).toEqual([[], [], [], []])
        expect(
            rows(`SELECT parent FROM drive_items WHERE id IN ('${one.id}', '${two.id}')`)
        ).toEqual([{ parent: null }, { parent: null }])
    })

    test('names the person in the audit log', async () => {
        const { alice, one } = await shared()
        await move(alice, [one], null)
        const [entry] = rows(
            `SELECT actor FROM core_audit_logs WHERE resource_id = '${one.id}' AND verb = 'updated'`
        )
        expect(entry?.actor).toBe(alice.id)
    })

    test('takes the same item two times', async () => {
        const { alice, bob, one, inOne } = await shared()
        await move(alice, [one, one], null)
        expect(rightsOf(bob, one, inOne)).toEqual([[], []])
    })

    test('takes items that are below each other, in each order', async () => {
        for (const childFirst of [true, false]) {
            const { alice, bob, one, inOne } = await shared()
            await move(alice, childFirst ? [inOne, one] : [one, inOne], null)
            expect(rightsOf(bob, one, inOne)).toEqual([[], []])
        }
    })

    test('of an editor between two folders of their shares', async () => {
        const alice = await clients.signIn('member')
        const bob = await clients.signIn('member')
        const from = await make(alice)
        const to = await make(alice)
        const old = await share(alice, from, bob)
        const next = await share(alice, to, bob)
        const item = await make(alice, { parent: from.id })
        const below = await make(alice, { parent: item.id })
        await server.jobs.idle()
        await move(bob, [item], to)
        await server.jobs.idle()
        const sharesOf = (id: unknown) =>
            rows(`SELECT share FROM drive_access WHERE item = '${id}' AND share IS NOT NULL`)
        expect(sharesOf(item.id)).toEqual([{ share: next.id }])
        expect(sharesOf(below.id)).toEqual([{ share: next.id }])
        expect(old.id).not.toBe(next.id)
    })
})

describe('a move of a selection to the trash', () => {
    test('hides the rights of each item and of all below it, and leaves no mark', async () => {
        const { alice, bob, one, two, inOne, inTwo } = await shared()
        await trash(alice, [one, two])
        expect(rightsOf(bob, one, two, inOne, inTwo)).toEqual([[1], [1], [1], [1]])
        expect(marks()).toEqual([])
    })

    test('takes a child and then its folder', async () => {
        const { alice, bob, one, inOne } = await shared()
        await trash(alice, [inOne, one])
        expect(rightsOf(bob, one, inOne)).toEqual([[1], [1]])
    })

    // As the normal write: the child is in the trash by then
    test('refuses a folder and then its child, and changes nothing', async () => {
        const { alice, one, inOne } = await shared()
        const before = state()
        await expect(trash(alice, [one, inOne])).rejects.toMatchObject({ reason: 'item_in_trash' })
        expect(state()).toBe(before)
        expect(marks()).toEqual([])
    })
})

// A client that lost the answer sends the call again
describe('the same call again', () => {
    test('of a move writes nothing', async () => {
        const { alice, one, two } = await shared()
        await move(alice, [one, two], null)
        // The jobs of the first call write too
        await server.jobs.idle()
        const before = state()
        await expect(move(alice, [one, two], null)).resolves.toEqual({ written: 0 })
        expect(state()).toBe(before)
    })

    // The trash hides the item from an editor, who still gets no error
    test('of a move to the trash writes nothing, also for an editor', async () => {
        const { alice, bob, one } = await shared()
        for (const user of [bob, alice]) {
            await trash(user, [one])
            await server.jobs.idle()
            const before = state()
            await expect(trash(user, [one])).resolves.toEqual({ written: 0 })
            expect(state()).toBe(before)
            await alice.connection.write([
                { op: 'update', collection: ITEMS, id: one.id, set: { trashed_at: null } },
            ])
            await server.jobs.idle()
        }
    })

    test('of a person with no right is refused for an item in the trash too', async () => {
        const { alice, folder, one } = await shared()
        const eve = await clients.signIn('member')
        const viewer = await clients.signIn('member')
        await share(alice, folder, viewer, 'viewer')
        await server.jobs.idle()
        await trash(alice, [one])
        for (const user of [eve, viewer]) {
            await expect(trash(user, [one])).rejects.toMatchObject({ reason: 'no_such_item' })
        }
    })
})

// The rows of items with nothing below are written for all of them together
describe('a list of files and folders', () => {
    test('gets the rows of the new folder, each of them', async () => {
        const { alice, bob, folder, one, inOne, inTwo } = await shared()
        const to = await make(alice)
        const eve = await clients.signIn('member')
        await share(alice, to, eve, 'viewer')
        await server.jobs.idle()
        await move(alice, [one, inTwo], to)
        await server.jobs.idle()
        expect(rightsOf(bob, one, inOne, inTwo, folder)).toEqual([[], [], [], [0]])
        expect(rightsOf(eve, one, inOne, inTwo)).toEqual([[0], [0], [0]])
    })

    test('gets the rows of the owner of the new tree', async () => {
        const { alice, bob, folder, one, two, inTwo } = await shared()
        const mine = await make(bob)
        const kept = await make(bob, { parent: folder.id })
        const file = await make(bob, { parent: kept.id })
        await server.jobs.idle()
        await move(bob, [kept], mine)
        await server.jobs.idle()
        expect(rightsOf(alice, kept, file)).toEqual([[], []])
        await move(bob, [file], two)
        expect(rightsOf(alice, file)).toEqual([[0]])
        expect(rightsOf(bob, one, inTwo)).toEqual([[0], [0]])
    })

    test('is hidden in the trash, each of them', async () => {
        const { alice, bob, one, inTwo } = await shared()
        await trash(alice, [one, inTwo])
        expect(rightsOf(bob, one, inTwo)).toEqual([[1], [1]])
        expect(
            rows(`SELECT trashed_at IS NULL AS live FROM drive_items WHERE id = '${inTwo.id}'`)
        ).toEqual([{ live: 0 }])
    })
})

/** The rows of the items, with the names of `names` for ids, so that two set-ups compare. */
function grantsOf(items: readonly { id: string }[], names: ReadonlyMap<unknown, string>) {
    return items.map(item =>
        rows(
            `SELECT a.user, a.group_id, a.role, a.can_write, a.hidden, s.item AS shared FROM drive_access AS a
                LEFT JOIN drive_shares AS s ON s.id = a.share WHERE a.item = '${item.id}'`
        )
            .map(row =>
                [
                    names.get(item.id),
                    names.get(row.user) ?? String(row.group_id),
                    row.role,
                    row.can_write,
                    row.hidden,
                    row.shared ? names.get(row.shared) : 'tree',
                ].join(' ')
            )
            .sort()
    )
}

/** A folder attached to a document of Carol's tree, which Alice can write. */
async function attachedFolder() {
    const alice = await clients.signIn('member')
    const carol = await clients.signIn('member')
    const top = await make(carol)
    await share(carol, top, alice)
    const doc = await make(alice, { parent: top.id, is_folder: false })
    const target = await make(alice, { attached_to: doc.id })
    return { alice, carol, top, target }
}

// The owner of the tree of such a folder is that of its document
describe('a folder that is attached to a document', () => {
    /** Items of each kind that one list can have, and that go to the attached folder. */
    async function mixed() {
        const { alice, carol, top, target } = await attachedFolder()
        const bob = await clients.signIn('member')
        const dave = await clients.signIn('member')
        const root = await make(alice)
        await share(alice, root, bob)
        const own = await make(alice, { is_folder: false })
        const folder = await make(alice)
        const inside = await make(alice, { parent: folder.id, is_folder: false })
        const shared = await make(alice, { is_folder: false })
        await share(alice, shared, dave)
        const fromAbove = await make(alice, { parent: root.id, is_folder: false })
        await server.jobs.idle()
        const items = { own, folder, shared, fromAbove, inside, root, top }
        const people = { alice, bob, carol, dave }
        const names = new Map<unknown, string>(
            Object.entries({ ...items, ...people }).map(([name, { id }]) => [id, name])
        )
        const list = [own, folder, shared, fromAbove]
        return { alice, target, list, all: [...list, inside], names }
    }

    test('gets from a list the rows that single writes give', async () => {
        const single = await mixed()
        for (const item of single.list) {
            await single.alice.connection.write([
                { op: 'update', collection: ITEMS, id: item.id, set: { parent: single.target.id } },
            ])
        }
        const list = await mixed()
        await move(list.alice, list.list, list.target)
        await server.jobs.idle()
        expect(grantsOf(list.all, list.names)).toEqual(grantsOf(single.all, single.names))
    })

    const ways = [
        [
            'a normal write',
            (user: SignedInClient, item: { id: string }, parent: { id: string }) =>
                user.connection.write([
                    { op: 'update', collection: ITEMS, id: item.id, set: { parent: parent.id } },
                ]),
        ],
        [
            'drive.moveTree',
            (user: SignedInClient, item: { id: string }, parent: { id: string }) =>
                move(user, [item], parent),
        ],
    ] as const

    describe.each(ways)('by %s', (_, put) => {
        test('does not take a folder with files of another person', async () => {
            const { alice, carol, target } = await attachedFolder()
            const bob = await clients.signIn('member')
            const mine = await make(alice)
            await share(alice, mine, bob)
            const theirs = await make(bob, { parent: mine.id, is_folder: false })
            await server.jobs.idle()
            await expect(put(alice, mine, target)).rejects.toMatchObject({
                reason: 'folder_has_others_items',
            })
            await server.jobs.idle()
            expect(rightsOf(carol, mine, theirs)).toEqual([[], []])
        })

        test('takes a folder of the owner with own files', async () => {
            const { alice, carol, target } = await attachedFolder()
            const mine = await make(alice)
            const below = await make(alice, { parent: mine.id, is_folder: false })
            await server.jobs.idle()
            await put(alice, mine, target)
            await server.jobs.idle()
            expect(rightsOf(carol, mine, below)).toEqual([[0], [0]])
        })

        test('lets another person move an item only inside the tree of its owner', async () => {
            const { alice, carol, top, target } = await attachedFolder()
            const bob = await clients.signIn('member')
            const plain = await make(alice)
            for (const item of [plain, target]) await share(alice, item, bob)
            await share(carol, top, bob)
            const outside = await make(alice, { parent: plain.id, is_folder: false })
            const inside = await make(alice, { parent: target.id, is_folder: false })
            const inTop = await make(alice, { parent: top.id, is_folder: false })
            await server.jobs.idle()
            const refused = { reason: 'no_such_folder' }
            await expect(put(bob, outside, target)).rejects.toMatchObject(refused)
            await expect(put(bob, inside, plain)).rejects.toMatchObject(refused)
            // The attached folder and `top` are in the tree of Carol
            await put(bob, inside, top)
            await put(bob, inTop, target)
        })
    })

    test('gives the row of the owner of that tree away when an item leaves it', async () => {
        const { alice, carol, top, target } = await attachedFolder()
        const tree = async () => {
            const folder = await make(alice, { parent: target.id })
            const below = await make(alice, { parent: folder.id, is_folder: false })
            return { folder, below }
        }
        const single = await tree()
        const list = await tree()
        await server.jobs.idle()
        // With no share of the tree, only the row of its owner says where the items are
        const [grant] = rows(`SELECT id FROM drive_shares WHERE item = '${top.id}'`)
        await carol.connection.write([
            { op: 'delete', collection: 'drive/shares', id: String(grant?.id) },
        ])
        expect(rightsOf(carol, single.folder, single.below)).toEqual([[0], [0]])
        await alice.connection.write([
            { op: 'update', collection: ITEMS, id: single.folder.id, set: { parent: null } },
        ])
        await move(alice, [list.folder], null)
        for (const { folder, below } of [single, list]) {
            expect(rightsOf(carol, folder, below)).toEqual([[], []])
        }
    })
})

describe('a guest', () => {
    // A guest gets nothing from a group, also not the silent answer of a repeat
    test('is refused for an item that a group of theirs could write, after it went to the trash', async () => {
        const manager = await clients.signIn('owner')
        const alice = await clients.signIn('member')
        const guest = await clients.signIn('guest')
        const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
        database(db =>
            db
                .prepare('INSERT INTO group_members (id, group_id, user) VALUES (?, ?, ?)')
                .run(newId(), String(group.id), guest.id)
        )
        await insert(manager, 'core/org_pkg_access', {
            id: newId(),
            user: guest.id,
            pkg: 'drive',
            access: 'full',
        })
        const folder = await make(alice)
        await insert(alice, 'drive/shares', {
            id: newId(),
            item: folder.id,
            group_id: group.id,
            role: 'editor',
        })
        const item = await make(alice, { parent: folder.id })
        await server.jobs.idle()
        await trash(alice, [item])
        await expect(trash(guest, [item])).rejects.toMatchObject({ reason: 'no_such_item' })
    })
})

describe('a list that is too long', () => {
    test('of any length is refused with the text of the app', async () => {
        const alice = await clients.signIn('member')
        const ids = Array.from({ length: 10_001 }, () => ({ id: newId() }))
        await expect(trash(alice, ids)).rejects.toMatchObject({
            reason: 'too_many_items',
            message: tooManyItems,
        })
    })
})

describe('a person with no right', () => {
    const noItem = { code: 'rejected', reason: 'no_such_item' }

    test('on an item learns nothing about it, and changes nothing', async () => {
        const { alice, bob, folder, one } = await shared()
        const eve = await clients.signIn('member')
        const viewer = await clients.signIn('member')
        await share(alice, folder, viewer, 'viewer')
        await server.jobs.idle()
        const own = await make(eve)
        const before = state()
        for (const call of [
            () => move(eve, [one], own),
            () => move(eve, [own, one], null),
            () => trash(eve, [one]),
            () => trash(eve, [{ id: newId() }]),
            () => move(viewer, [one], null),
            () => trash(viewer, [one]),
        ]) {
            await expect(call()).rejects.toMatchObject(noItem)
        }
        expect(state()).toBe(before)
        expect(rightsOf(bob, one)).toEqual([[0]])
    })

    test('on the target folder can put no file there', async () => {
        const { bob } = await shared()
        const eve = await clients.signIn('member')
        const closed = await make(eve)
        const own = await make(bob)
        const before = state()
        await expect(move(bob, [own], closed)).rejects.toMatchObject({ reason: 'no_such_folder' })
        expect(state()).toBe(before)
    })
})

describe('a failure in the middle', () => {
    test('of the checks changes nothing', async () => {
        const { alice, one, two, inOne } = await shared()
        const before = state()
        // The second item cannot go into itself
        await expect(move(alice, [two, one], inOne)).rejects.toMatchObject({
            reason: 'folder_cycle',
        })
        expect(state()).toBe(before)
        expect(marks()).toEqual([])
    })

    /** The removal or the hiding of one row fails, after each write of an item. */
    async function broken(when: string, run: () => Promise<unknown>) {
        database(db =>
            db.exec(`CREATE TRIGGER zz_fail ${when} BEGIN SELECT RAISE(ABORT, 'broken'); END`)
        )
        try {
            // The failure of the server, and not a refusal of a check
            await expect(run()).rejects.toMatchObject({ code: 'invalid_row' })
        } finally {
            database(db => db.exec('DROP TRIGGER zz_fail'))
        }
    }

    test('of the removal of the rights changes nothing', async () => {
        const { alice, one, two, inTwo } = await shared()
        const before = state()
        await broken(`BEFORE DELETE ON drive_access WHEN old.item = '${inTwo.id}'`, () =>
            move(alice, [one, two], null)
        )
        expect(state()).toBe(before)
        expect(marks()).toEqual([])
    })

    test('of the hiding of the rights changes nothing', async () => {
        const { alice, one, two, inTwo } = await shared()
        const before = state()
        await broken(`BEFORE UPDATE ON drive_access WHEN old.item = '${inTwo.id}'`, () =>
            trash(alice, [one, two])
        )
        expect(state()).toBe(before)
        expect(marks()).toEqual([])
    })
})

describe('a mark', () => {
    const write = (user: SignedInClient, item: { id: string }, set: Row) =>
        user.connection.write([{ op: 'update', collection: ITEMS, id: item.id, set }])

    test('of another trash state does not make the write skip the tree', async () => {
        const { alice, bob, folder, one, inOne } = await shared()
        leaveMark(one, { parent: folder.id, old_parent: folder.id, trashed_at: 5 })
        await write(alice, one, { trashed_at: Date.now() })
        expect(rightsOf(bob, one, inOne)).toEqual([[1], [1]])
        expect(marks()).toEqual([])
    })

    test('of another old folder does not make the write skip the tree', async () => {
        const { alice, bob, one, two, inOne } = await shared()
        leaveMark(one, { parent: '', old_parent: two.id })
        await write(alice, one, { parent: null })
        expect(rightsOf(bob, one, inOne)).toEqual([[], []])
        expect(marks()).toEqual([])
    })

    // The hook looks at the rows of the item itself
    test('of work that is not done does not make the write skip the tree', async () => {
        const { alice, bob, folder, one, inOne } = await shared()
        leaveMark(one, { parent: '', old_parent: folder.id })
        await write(alice, one, { parent: null })
        expect(rightsOf(bob, one, inOne)).toEqual([[], []])
        expect(marks()).toEqual([])
    })

    test('is not for a client to read or write', async () => {
        const { alice, one } = await shared()
        leaveMark(one, { parent: '' })
        await expect(
            insert(alice, 'drive/tree_marks', { id: newId(), item: one.id, parent: '' })
        ).rejects.toMatchObject({ code: expect.any(String) })
        const answer = new Promise((found, failed) => {
            const nothing = () => undefined
            alice.connection.subscribe(
                'drive/tree_marks',
                { where: null },
                {
                    onSnapshot: rows => found(rows),
                    onDelta: nothing,
                    onInsert: nothing,
                    onUpdate: nothing,
                    onDelete: nothing,
                    onError: failed,
                }
            )
        })
        // No rule gives a row, not to the owner of the item
        await expect(answer).resolves.toEqual([])
        database(db => db.exec('DELETE FROM drive_tree_marks'))
    })
})
