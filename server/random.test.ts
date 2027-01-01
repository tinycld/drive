// Many writes of the tree in a random order with fixed seeds, while the jobs wait and then run one by one. After each
// write, no row of `drive/access` is one that a calculation of the full tree does not give. After the last job, the rows
// are the same as that calculation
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
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { orphanRows } from '../tests/hidden-rows'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const STEPS = 60
// What the server answers for a write that it does not do
const REFUSALS = ['rejected', 'rule_denied', 'invalid_row', 'not_found', 'conflict']
// A spread gives rows to 200 items in one run, so a folder with more takes two
const BULK = 220

// Each job of a tree waits until the test moves the clock of the server to it
const HOLD = `CREATE TRIGGER held_jobs AFTER INSERT ON _jobs WHEN NEW.kind = 'job' AND NEW.name LIKE '%-tree'
    BEGIN UPDATE _jobs SET run_at = run_at + 600000 WHERE id = NEW.id; END`

const temporary = mkdtempSync(join(tmpdir(), 'drive-random-'))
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

const all = <T>(sql: string, ...values: string[]) =>
    database(db => db.prepare(sql).all(...values) as unknown as T[])

interface Item {
    id: string
    name: string
    is_folder: number
    owner: string
    parent: string | null
    attached_to: string | null
    trashed_at: number | null
    trashed_root: string | null
}

interface Share {
    id: string
    item: string
    user: string
    role: string
}

interface Access {
    item: string
    share: string | null
    user: string
    role: string
    can_write: number
    hidden: number
}

/** The world of one seed: its people, and the items that they own. */
interface World {
    people: SignedInClient[]
    ids: string[]
}

const read = (world: World) => {
    const owners = JSON.stringify(world.people.map(person => person.id))
    const items = all<Item>(
        `SELECT id, name, is_folder, owner, parent, attached_to, trashed_at, trashed_root FROM drive_items
            WHERE owner IN (SELECT value FROM json_each(?))`,
        owners
    )
    const ids = JSON.stringify(items.map(item => item.id))
    const shares = all<Share>(
        'SELECT id, item, user, role FROM drive_shares WHERE item IN (SELECT value FROM json_each(?))',
        ids
    )
    const rows = all<Access>(
        `SELECT item, share, user, role, can_write, hidden FROM drive_access
            WHERE item IN (SELECT value FROM json_each(?))`,
        ids
    )
    return { items, shares, rows }
}

const keyOf = (item: string, share: string | null) => `${item} ${share ?? 'owner'}`

/** The rows that a calculation of the full tree gives. */
function fresh(items: Item[], shares: Share[]) {
    const byId = new Map(items.map(item => [item.id, item]))
    const expected = new Map<string, Omit<Access, 'item' | 'share'>>()
    for (const item of items) {
        const chain = [item]
        for (let at = item; ; ) {
            const above = byId.get(at.attached_to || at.parent || '')
            if (!above) break
            chain.push(above)
            at = above
        }
        const hidden = chain.some(at => at.trashed_at && !at.trashed_root) ? 1 : 0
        const isAttached = Boolean(item.attached_to)
        // What an attached file takes from above lets nobody write. A share of the file itself gives its own role
        const give = (share: string | null, user: string, role: string, isOwnShare = false) => {
            const isReadOnly = isAttached && !isOwnShare
            expected.set(keyOf(item.id, share), {
                user,
                hidden,
                role: isReadOnly ? 'viewer' : role,
                can_write: isReadOnly || role === 'viewer' || role === 'commentor' ? 0 : 1,
            })
        }
        const top = chain.at(-1)
        if (top && top.owner !== item.owner) give(null, top.owner, 'owner')
        for (const share of shares) {
            if (!chain.some(at => at.id === share.item)) continue
            give(share.id, share.user, share.role, share.item === item.id)
        }
    }
    return expected
}

const describeRow = (items: Item[], key: string) => {
    const [item, share] = key.split(' ')
    const found = items.find(at => at.id === item)
    return `${found?.name} (${share === 'owner' ? 'tree owner' : 'share'})`
}

/** The rows that should not be there. */
function tooMany(world: World) {
    const { items, shares, rows } = read(world)
    const expected = fresh(items, shares)
    return rows.flatMap(row => {
        const key = keyOf(row.item, row.share)
        const right = expected.get(key)
        const isRight =
            right &&
            right.user === row.user &&
            right.role === row.role &&
            right.can_write === row.can_write &&
            (row.hidden === 1 || right.hidden === 0)
        return isRight ? [] : [describeRow(items, key)]
    })
}

/** The rows that are not there, and those with another mark of the trash. */
function tooFew(world: World) {
    const { items, shares, rows } = read(world)
    const held = new Map(rows.map(row => [keyOf(row.item, row.share), row]))
    return [...fresh(items, shares)]
        .filter(([key, right]) => held.get(key)?.hidden !== right.hidden)
        .map(([key]) => describeRow(items, key))
}

const waiting = () =>
    all<{ at: number }>(`SELECT run_at AS at FROM _jobs WHERE state = 'waiting' AND kind = 'job'
        AND name LIKE '%-tree' ORDER BY run_at`)

/** Runs the jobs that wait up to the time `at`. The parts that they enqueue wait too. */
async function runUpTo(at: number) {
    const { now } = await server.jobs.drain()
    await server.jobs.drain({ withinMs: Math.max(at - now, 0) })
}

function random(seed: number) {
    let state = seed
    const next = () => {
        state = (state * 48271) % 2147483647
        return state / 2147483647
    }
    const below = (count: number) => Math.floor(next() * count)
    const pick = <T>(list: readonly T[]) => list[below(list.length)] as T
    return { below, pick }
}

type Random = ReturnType<typeof random>

const itemRow = (owner: string, values: Row): Row => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner,
    ...values,
})

async function build(): Promise<World> {
    const people: SignedInClient[] = []
    for (let at = 0; at < 3; at += 1) people.push(await clients.signIn('member'))
    const world: World = { people, ids: [] }
    const [alice, bob, carol] = people as [SignedInClient, SignedInClient, SignedInClient]
    const add = async (user: SignedInClient, values: Row) => {
        const row = itemRow(user.id, values)
        await insert(user, ITEMS, row)
        world.ids.push(String(row.id))
        return String(row.id)
    }
    const top = await add(alice, { is_folder: true, name: 'top' })
    const other = await add(alice, { is_folder: true, name: 'other' })
    const mine = await add(bob, { is_folder: true, name: 'mine' })
    await add(carol, { is_folder: true, name: 'hers' })
    // Folders in folders, so that a late spread leaves a folder without a row that another item of the share has
    const left = await add(alice, { is_folder: true, parent: top, name: 'left' })
    await add(alice, { is_folder: true, parent: left, name: 'low' })
    const right = await add(alice, { is_folder: true, parent: top, name: 'right' })
    await add(alice, { parent: right, name: 'leaf' })
    const deep = await add(alice, { is_folder: true, parent: other, name: 'deep' })
    const doc = await add(alice, { parent: deep, name: 'doc' })
    await add(alice, { attached_to: doc, name: 'image' })
    const bulk = await add(bob, { is_folder: true, parent: mine, name: 'bulk' })
    const many = Array.from({ length: BULK }, () => itemRow(bob.id, { parent: bulk }))
    for (let at = 0; at < many.length; at += 100) {
        await bob.connection.write(
            many.slice(at, at + 100).map(row => ({ op: 'insert' as const, collection: ITEMS, row }))
        )
    }
    // A few of them move by themselves
    world.ids.push(...many.slice(-3).map(row => String(row.id)))
    for (const [owner, item, person] of [
        [alice, top, bob],
        [alice, top, carol],
        [bob, mine, alice],
    ] as const) {
        await insert(owner, SHARES, { id: newId(), item, user: person.id, role: 'editor' })
    }
    await server.jobs.idle()
    return world
}

function isBelow(items: Item[], item: Item, top: string) {
    for (let at: Item | undefined = item; at; ) {
        if (at.id === top) return true
        const above: string = at.attached_to || at.parent || ''
        at = items.find(found => found.id === above)
    }
    return false
}

const setOp = (id: string, set: Row) => ({ op: 'update' as const, collection: ITEMS, id, set })

/** One random write. Gives its name. The server refuses many of them, which changes nothing. */
async function step(world: World, { below, pick }: Random) {
    const { items, shares, rows } = read(world)
    const named = items.filter(item => world.ids.includes(item.id))
    const folders = items.filter(item => item.is_folder)
    const person = (id: string) => world.people.find(at => at.id === id) as SignedInClient
    // The owner does most writes, so that most of them pass
    const writer = (item: Item) => (below(4) ? person(item.owner) : pick(world.people))
    const item = pick(named)
    const user = writer(item)
    // Mostly a folder that the writer reaches
    const reached = folders.filter(
        folder =>
            folder.owner === user.id ||
            rows.some(row => row.item === folder.id && row.user === user.id && !row.hidden)
    )
    const target = () => (below(5) ? pick(reached.length && below(8) ? reached : folders).id : null)
    const moveTo = () => ({ parent: target() })
    const newShare = (found: Item) => ({
        id: newId(),
        item: found.id,
        user: pick(world.people).id,
        role: pick(['viewer', 'editor']),
    })
    const shareOp = (found: Item) => ({
        op: 'insert' as const,
        collection: SHARES,
        row: newShare(found),
    })
    const bothOrders = <T>(ops: T[]) => (below(2) ? ops : [...ops].reverse())

    const writes: Record<string, () => Promise<unknown>> = {
        move: () => user.connection.write([setOp(item.id, moveTo())]),
        moveTwo: () =>
            user.connection.write([
                setOp(item.id, moveTo()),
                setOp(pick(below(3) ? named : [item]).id, moveTo()),
            ]),
        create: async () => {
            const folder = pick(folders)
            const user = writer(folder)
            const row = itemRow(user.id, { parent: folder.id, is_folder: below(2) === 0 })
            await insert(user, ITEMS, row)
            world.ids.push(String(row.id))
        },
        share: () => insert(person(item.owner), SHARES, newShare(item)),
        // The two collections of one write, in both orders
        shareAndMove: () => {
            // Mostly the case that a spread must see: an item goes into the folder that gets the share
            const folder = pick(folders.filter(at => at.owner === item.owner))
            const parent = below(4) ? folder.id : target()
            const ops = [shareOp(folder), setOp(item.id, { parent })]
            return person(item.owner).connection.write(bothOrders(ops))
        },
        shareAndCreate: async () => {
            const folder = pick(folders)
            const row = itemRow(folder.owner, { parent: folder.id, is_folder: below(2) === 0 })
            await person(folder.owner).connection.write(
                bothOrders([shareOp(folder), { op: 'insert' as const, collection: ITEMS, row }])
            )
            world.ids.push(String(row.id))
        },
        role: () => {
            const share = pick(shares)
            const owner = items.find(at => at.id === share.item) as Item
            return person(owner.owner).connection.write([
                {
                    op: 'update',
                    collection: SHARES,
                    id: share.id,
                    set: { role: pick(['viewer', 'editor']) },
                },
            ])
        },
        unshare: () => {
            const share = pick(shares)
            const owner = items.find(at => at.id === share.item) as Item
            return person(owner.owner).connection.write([
                { op: 'delete', collection: SHARES, id: share.id },
            ])
        },
        trash: () => user.connection.write([setOp(item.id, { trashed_at: Date.now() })]),
        restore: () => {
            const gone = named.filter(at => at.trashed_at && !at.trashed_root)
            const found = gone.length ? pick(gone) : item
            const set: Row = { trashed_at: null }
            if (below(2)) set.parent = target()
            return writer(found).connection.write([setOp(found.id, set)])
        },
    }
    // The case that a late spread makes: a folder lacks the row of a share that an item has, and the item goes below it,
    // and later the folder leaves
    const held = new Set(rows.map(row => keyOf(row.item, row.share)))
    const lacking = rows.flatMap(row => {
        const share = shares.find(at => at.id === row.share)
        if (!share || share.item === row.item) return []
        return folders
            .filter(folder => folder.id !== row.item && !held.has(keyOf(folder.id, share.id)))
            .filter(folder => isBelow(items, folder, share.item))
            .map(folder => ({ item: items.find(at => at.id === row.item) as Item, folder }))
    })
    // A new share of a folder with folders in it makes a spread that waits
    const full = named.filter(at => folders.some(folder => folder.parent === at.id))
    if (full.length) {
        writes.spread = () => {
            const folder = pick(full)
            return insert(person(folder.owner), SHARES, {
                id: newId(),
                item: folder.id,
                user: pick(world.people).id,
                role: 'editor',
            })
        }
    }
    if (lacking.length) {
        writes.below = () => {
            const { item, folder } = pick(lacking)
            const user = person(item.owner)
            return user.connection.write([setOp(item.id, { parent: folder.id })])
        }
    }

    const names = ['move', 'move', 'move', 'move', 'moveTwo', 'create', 'share', 'share', 'trash']
    names.push('restore', 'restore', 'shareAndMove', 'shareAndMove', 'shareAndCreate')
    if (shares.length) names.push('role', 'unshare')
    if (full.length) names.push('spread', 'spread')
    if (lacking.length) names.push('below', 'below', 'below', 'below')
    const name = pick(names)
    try {
        await writes[name]?.()
        return name
    } catch (error) {
        // A refusal changes nothing. `not_found` is the answer for an item that the writer cannot see
        const { code = '', reason } = error as { code?: string; reason?: string }
        if (!REFUSALS.includes(code)) throw error
        return `${name}, refused (${reason ?? code})`
    }
}

test.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i', async seed => {
    const dice = random(seed * 7919)
    const world = await build()
    expect(tooFew(world)).toEqual([])
    database(db => db.exec(HOLD))
    const done: string[] = []
    try {
        for (let at = 0; at < STEPS; at += 1) {
            done.push(await step(world, dice))
            await server.jobs.idle()
            // A job runs after some writes only, so the next writes find a spread that is not done
            const jobs = waiting()
            if (jobs.length && dice.below(3) === 0) {
                done.push('job')
                await runUpTo(dice.pick(jobs).at)
            }
            expect({ done, rows: tooMany(world) }).toEqual({ done, rows: [] })
            expect({ done, rows: orphanRows(temporary) }).toEqual({ done, rows: [] })
        }
    } finally {
        database(db => db.exec('DROP TRIGGER held_jobs'))
    }
    for (let jobs = waiting(); jobs.length; jobs = waiting()) await runUpTo(jobs.at(-1)?.at ?? 0)
    await server.jobs.drain({ withinMs: 120_000 })
    expect({ done, rows: tooMany(world) }).toEqual({ done, rows: [] })
    expect({ done, rows: tooFew(world) }).toEqual({ done, rows: [] })
    const passed = done.filter(name => !name.includes('refused') && name !== 'job')
    process.stdout.write(`seed ${seed}: ${passed.length} writes passed of ${STEPS}\n`)
    // Each seed makes 300 items and 60 writes
}, 180_000)
