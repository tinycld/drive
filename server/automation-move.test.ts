// The action `move-to-folder` of the rules: a move with the rights of the owner of the rule, as a move by hand
import { globSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    rows,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { MOST_SHARED_IN_A_MOVE, MOST_SHARED_IN_A_TREE_MOVE, sharedTooOften } from '../shared/limits'
import { definitions } from './automation-definitions'

const ITEMS = 'drive/items'
const NOT_THE_RECORD = 'This action cannot use the record that the rule names.'

// The directory of the database, which `startWithJobs` makes
let temporary = ''
let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    server = await startWithJobs(() => {
        temporary = String(process.env.TMPDIR)
        return startCoreServer()
    })
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

function database(sql: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        db.exec(sql)
    } finally {
        db.close()
    }
}

function found(sql: string) {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return db.prepare(sql).all()
    } finally {
        db.close()
    }
}

const member = () => clients.signIn('member')

const itemOf = (owner: SignedInClient, values: Row = {}): Row & { id: string } => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})
const make = (user: SignedInClient, values: Row = {}) => insert(user, ITEMS, itemOf(user, values))
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    make(user, { is_folder: true, ...values })
const share = (
    owner: SignedInClient,
    item: { id: string },
    person: SignedInClient,
    role = 'editor'
) => insert(owner, 'drive/shares', { id: newId(), item: item.id, user: person.id, role })

/** A rule that moves each new item whose name starts with `Move` into `folder`. */
async function moveRule(
    user: SignedInClient,
    folder: { id: string },
    scope: 'personal' | 'org' = 'personal'
) {
    const id = newId()
    const condition = { field: 'name', op: 'starts_with', value: `Move ${id}` }
    await insert(user, 'core/rules', {
        id,
        name: 'rule',
        scope,
        owner: user.id,
        trigger_ref: 'drive:file-added',
        conditions: { match: 'all', groups: [{ match: 'all', conditions: [condition] }] },
        actions: [{ uid: 'a', ref: 'drive:move-to-folder', params: { parent: folder.id } }],
    })
    return { id, name: `Move ${id}` }
}

interface Rule {
    id: string
    name: string
}

async function runOf(user: SignedInClient, rule: Rule) {
    await settleJobs(server)
    // The other records of a test do not match the condition of the rule
    const runs = (await rows(user, 'core/rule_runs')).filter(
        run => run.rule === rule.id && run.matched
    )
    expect(runs).toHaveLength(1)
    return (runs[0]?.results as { status: string; message?: string }[])[0]
}

const parentOf = async (item: { id: string }) =>
    (await server.records.get(ITEMS, item.id))?.parent ?? null

describe('the action that moves a file', () => {
    test('puts the file of the owner into an own folder, and the log names the owner', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        const rule = await moveRule(alice, folder)
        // The move is a write of its own, which is later than the create
        const file = await make(alice, { name: rule.name })
        expect(await runOf(alice, rule)).toMatchObject({ status: 'ok' })
        const moved = await server.records.get(ITEMS, file.id)
        expect(moved?.parent).toBe(folder.id)
        expect(Number(moved?.updated)).toBeGreaterThan(Number(moved?.created_at))
        const entries = (await rows(manager, 'core/audit_logs')).filter(
            row => row.resource_id === file.id && row.verb === 'updated'
        )
        expect(entries.map(row => [row.actor, row.metadata])).toEqual([
            [alice.id, { rule: rule.id }],
        ])
    })

    test('puts it into a folder of another person in which the owner is editor', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(bob)
        await share(bob, folder, alice)
        const rule = await moveRule(alice, folder)
        const file = await make(alice, { name: rule.name })
        expect(await runOf(alice, rule)).toMatchObject({ status: 'ok' })
        expect(await parentOf(file)).toBe(folder.id)
        // The tree of Bob: Bob reads it now
        expect((await rows(bob, ITEMS)).map(row => row.id)).toContain(file.id)
    })

    test('refuses a folder that the owner can only read', async () => {
        const alice = await member()
        const bob = await member()
        const folder = await makeFolder(bob)
        await share(bob, folder, alice, 'viewer')
        const rule = await moveRule(alice, folder)
        const file = await make(alice, { name: rule.name })
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: NOT_THE_RECORD,
        })
        expect(await parentOf(file)).toBeNull()
    })

    test('refuses a file that the owner cannot write', async () => {
        const alice = await member()
        const bob = await member()
        const theirs = await makeFolder(bob)
        await share(bob, theirs, alice, 'viewer')
        const mine = await makeFolder(alice)
        const rule = await moveRule(alice, mine)
        const file = await make(bob, { name: rule.name, parent: theirs.id })
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: 'This file does not exist.',
        })
        expect(await parentOf(file)).toBe(theirs.id)
    })

    test('refuses a folder in the trash', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        const rule = await moveRule(alice, folder)
        await update(alice, ITEMS, folder.id, { trashed_at: Date.now() })
        const file = await make(alice, { name: rule.name })
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: 'This folder is in the trash.',
        })
        expect(await parentOf(file)).toBeNull()
    })

    // As by hand: only the owner of an item takes it to the tree of another person
    test('does not take the file of another person out of its tree', async () => {
        const alice = await member()
        const bob = await member()
        const carol = await member()
        const team = await makeFolder(alice)
        await share(alice, team, bob)
        const other = await makeFolder(carol)
        await share(carol, other, alice)
        const rule = await moveRule(alice, other)
        const file = await make(bob, { name: rule.name, parent: team.id })
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: 'This folder does not exist.',
        })
        expect(await parentOf(file)).toBe(team.id)
    })

    test('refuses a folder inside the moved folder', async () => {
        const alice = await member()
        const inner = newId()
        const rule = await moveRule(alice, { id: inner })
        const top = itemOf(alice, { name: rule.name, is_folder: true })
        // In one write, so the folder inside is there when the rule runs
        await alice.connection.write([
            { op: 'insert', collection: ITEMS, row: top },
            {
                op: 'insert',
                collection: ITEMS,
                row: itemOf(alice, { id: inner, is_folder: true, parent: top.id }),
            },
        ])
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: 'You cannot move a folder into itself or into a folder inside it.',
        })
        expect(await parentOf(top)).toBeNull()
    })

    // Core checks the account of the owner, and not the level in a package: that check is the action's own
    test('refuses an owner whose access to drive is read-only', async () => {
        const alice = await member()
        const bob = await member()
        const team = await makeFolder(alice)
        await share(alice, team, bob)
        const done = await makeFolder(alice)
        const rule = await moveRule(alice, done)
        const level = { id: newId(), user: alice.id, pkg: 'drive', access: 'readonly' }
        await insert(manager, 'core/org_pkg_access', level)
        const file = await make(bob, { name: rule.name, parent: team.id })
        expect(await runOf(alice, rule)).toMatchObject({
            status: 'error',
            message: 'The author of this rule cannot change files.',
        })
        expect(await parentOf(file)).toBe(team.id)
    })

    // An organization rule has the rights of its author, and no more
    test('of an organization rule refuses a file that its author cannot write', async () => {
        const alice = await member()
        const folder = await makeFolder(manager)
        const rule = await moveRule(manager, folder, 'org')
        const file = await make(alice, { name: rule.name })
        expect(await runOf(manager, rule)).toMatchObject({
            status: 'error',
            message: 'This file does not exist.',
        })
        expect(await parentOf(file)).toBeNull()
    })

    /** A run of the rule on a folder that a share on `team` gives to Bob, with `files` files in it. */
    async function moveFullFolder(files: number, { insideTeam = false } = {}) {
        const alice = await member()
        const bob = await member()
        const team = await makeFolder(alice)
        await share(alice, team, bob)
        const grant = (await rows(alice, 'drive/shares')).find(row => row.item === team.id)
        const out = await makeFolder(alice, insideTeam ? { parent: team.id } : {})
        const rule = await moveRule(alice, out)
        await server.jobs.idle()
        // The rule waits until the folder is full
        database(`CREATE TRIGGER later AFTER INSERT ON _jobs
            BEGIN UPDATE _jobs SET run_at = run_at + 86400000 WHERE id = NEW.id; END`)
        const folder = await make(alice, { name: rule.name, is_folder: true, parent: team.id })
        database(`DROP TRIGGER later;
            WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${files})
            INSERT INTO drive_items (id, name, is_folder, parent, owner, size)
                SELECT '${folder.id}' || i, 'filled ' || i, 0, '${folder.id}', '${alice.id}', 0 FROM n;
            INSERT INTO drive_access (id, item, share, user, role, can_write, hidden)
                SELECT 'right' || i.id, i.id, s.id, s.user, s.role, 1, 0
                FROM drive_items AS i, drive_shares AS s
                WHERE i.parent = '${folder.id}' AND s.id = '${grant?.id}'`)
        await server.jobs.drain({ withinMs: 172_800_000 })
        return { run: await runOf(alice, rule), folder, team, out }
    }

    // The rows must be right at the commit, with no help of a job that comes later
    test('into a folder attached to a document keeps the rows of the normal write', async () => {
        const alice = await member()
        const carol = await member()
        const top = await makeFolder(carol)
        await share(carol, top, alice)
        const doc = await make(alice, { parent: top.id })
        const target = await makeFolder(alice, { attached_to: doc.id })
        const rule = await moveRule(alice, target)
        const tree = async (name: string) => {
            const folder = await makeFolder(alice, { name, parent: top.id })
            const below = await make(alice, { parent: folder.id })
            return { folder, below }
        }
        await server.jobs.idle()
        database(`CREATE TRIGGER later_spread AFTER INSERT ON _jobs
            WHEN NEW.name IN ('drive.spread-tree', 'drive.mark-tree')
            BEGIN UPDATE _jobs SET run_at = run_at + 86400000 WHERE id = NEW.id; END`)
        const single = await tree(`Single ${newId()}`)
        const ofRule = await tree(rule.name)
        // The items below get their rows of the create at once. The rule runs as a job
        expect(await runOf(alice, rule)).toMatchObject({ status: 'ok' })
        await alice.connection.write([
            { op: 'update', collection: ITEMS, id: single.folder.id, set: { parent: target.id } },
        ])
        const grants = (item: { id: string }) => [
            ...found(`SELECT user, role, can_write, hidden FROM drive_access
                WHERE item = '${item.id}' ORDER BY user`),
        ]
        const [folder, below] = [grants(ofRule.folder), grants(ofRule.below)]
        database('DROP TRIGGER later_spread')
        expect(await parentOf(ofRule.folder)).toBe(target.id)
        expect(folder).toEqual(grants(single.folder))
        expect(below).toEqual(grants(single.below))
    })

    /** A folder attached to a document of Carol's tree, which Alice can write. */
    async function attachedFolder() {
        const alice = await member()
        const carol = await member()
        const top = await makeFolder(carol)
        await share(carol, top, alice)
        const doc = await make(alice, { parent: top.id })
        const target = await makeFolder(alice, { attached_to: doc.id })
        return { alice, carol, top, target }
    }

    test('into an attached folder refuses a folder with files of another person', async () => {
        const { alice, carol, target } = await attachedFolder()
        const bob = await member()
        const rule = await moveRule(alice, target)
        const theirs = newId()
        // The file of Bob, and the row of Alice as the owner of the tree, come with the folder: the rule runs at once
        database(`CREATE TRIGGER with_file AFTER INSERT ON drive_items WHEN NEW.name = '${rule.name}'
            BEGIN
                INSERT INTO drive_items (id, name, is_folder, parent, owner, size)
                    VALUES ('${theirs}', 'of Bob', 0, NEW.id, '${bob.id}', 0);
                INSERT INTO drive_access (id, item, share, user, role, can_write, hidden)
                    VALUES ('${newId()}', '${theirs}', NULL, '${alice.id}', 'owner', 1, 0);
            END`)
        const folder = await makeFolder(alice, { name: rule.name })
        const run = await runOf(alice, rule)
        database('DROP TRIGGER with_file')
        expect(run).toMatchObject({
            status: 'error',
            message: 'This folder has files of other people. Move them out first.',
        })
        expect(await parentOf(folder)).toBeNull()
        expect(
            found(`SELECT 1 FROM drive_access WHERE item = '${theirs}' AND user = '${carol.id}'`)
        ).toEqual([])
    })

    test('of another person moves a file into and out of an attached folder only in its tree', async () => {
        const { alice, carol, top, target } = await attachedFolder()
        const bob = await member()
        const plain = await makeFolder(alice)
        for (const item of [plain, target]) await share(alice, item, bob)
        await share(carol, top, bob)
        const result = async (from: { id: string }, to: { id: string }) => {
            const rule = await moveRule(bob, to)
            const file = await make(alice, { name: rule.name, parent: from.id })
            const run = await runOf(bob, rule)
            return [run?.status, await parentOf(file)]
        }
        expect(await result(plain, target)).toEqual(['error', plain.id])
        expect(await result(target, plain)).toEqual(['error', target.id])
        expect(await result(target, top)).toEqual(['ok', top.id])
    })

    // The write of the action has full authority, which has no bound of its own. The action takes the rows away in its
    // transaction, so its bound is that of `drive.moveTree`
    test('refuses a move that takes more rows of rights than one write can', async () => {
        // With the row of the folder, one row above the bound
        const { run, folder, team } = await moveFullFolder(MOST_SHARED_IN_A_TREE_MOVE)
        expect(run).toMatchObject({
            status: 'error',
            message: sharedTooOften('move', { moreThan: MOST_SHARED_IN_A_TREE_MOVE }),
        })
        expect(await parentOf(folder)).toBe(team.id)
    })

    // No row goes away, so there is no walk and no bound
    test('moves a folder of any size inside a share', async () => {
        const { run, folder, out } = await moveFullFolder(MOST_SHARED_IN_A_MOVE * 5, {
            insideTeam: true,
        })
        expect(run).toMatchObject({ status: 'ok' })
        expect(await parentOf(folder)).toBe(out.id)
    })

    test('moves a folder at the bound', async () => {
        const { run, folder, out } = await moveFullFolder(MOST_SHARED_IN_A_TREE_MOVE - 1)
        expect(run).toMatchObject({ status: 'ok' })
        expect(await parentOf(folder)).toBe(out.id)
    })

    test('does not move again when its job runs again after the write', async () => {
        const alice = await member()
        const folder = await makeFolder(alice)
        const rule = await moveRule(alice, folder)
        // The result of the step cannot be stored, so the job runs again
        database(`CREATE TRIGGER held_run BEFORE UPDATE ON core_rule_runs
            WHEN NEW.rule = '${rule.id}' AND NEW.results LIKE '%move-to-folder%'
            BEGIN SELECT RAISE(ABORT, 'held'); END`)
        const file = await make(alice, { name: rule.name })
        await server.jobs.idle()
        expect(await parentOf(file)).toBe(folder.id)
        // The job of the folder can run after the rule is there, and then the rule has a run that did not match
        const runs = (await rows(alice, 'core/rule_runs')).filter(
            run => run.rule === rule.id && run.matched
        )
        expect(runs).toHaveLength(1)
        expect(runs[0]?.finished_at).toBeNull()
        await update(alice, ITEMS, file.id, { parent: null })
        database('DROP TRIGGER held_run')
        await server.jobs.drain({ withinMs: 120_000 })
        expect(await runOf(alice, rule)).toMatchObject({ status: 'ok' })
        expect(await parentOf(file)).toBeNull()
    })
})

// The write of the action has no mark of core, so a trigger on a change of an item would start the rule of the action
// again, with no end
test('drive has no trigger on the change of an item', () => {
    const onChange = (definitions.triggers ?? []).filter(
        trigger =>
            'collection' in trigger && trigger.collection === ITEMS && trigger.on === 'update'
    )
    expect(onChange).toEqual([])
})
