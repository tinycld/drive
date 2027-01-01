// A job of a large tree goes on after a stop of the server. The harness of the tests loses its data at a stop, so this
// test uses the server of a real installation
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { type Connection, connect, newId, type Row } from '@ferrobase/client'
import { insert, rows, untilPasses } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'

const app = resolve(import.meta.dirname, '../../..')
const binary = process.env.FERROBASE_BIN ?? resolve(app, '../ferrobase/ferrobase')
const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const PUBLIC_URL = 'http://127.0.0.1'

const data = mkdtempSync(join(tmpdir(), 'drive-restart-'))
// One build for both starts
const built = mkdtempSync(join(tmpdir(), 'drive-restart-build-'))
const id = newId()
let child: ChildProcess
let closed: Promise<unknown>
let connection: Connection
// The stderr of each start
const lines: string[] = []

async function start() {
    const args = ['serve', '--app', app, '--prebuilt', built, '--data', data]
    const retry = ['--job-retry-base-ms', '500', '--job-attempts', '100']
    child = spawn(binary, [...args, '--port', '0', '--public-url', PUBLIC_URL, ...retry])
    closed = once(child, 'close')
    if (child.stderr) createInterface({ input: child.stderr }).on('line', line => lines.push(line))
    return new Promise<string>((ready, reject) => {
        child.once('close', code => {
            reject(new Error(`serve ended with ${code}\n${lines.slice(-30).join('\n')}`))
        })
        if (!child.stdout) return
        createInterface({ input: child.stdout }).on('line', line => {
            const event = JSON.parse(line)
            if (event.event === 'ready') ready(event.url)
        })
    })
}

async function stop() {
    connection?.close()
    if (child && child.exitCode === null) child.kill('SIGTERM')
    await closed
}

function auth(command: string[]) {
    const at = ['--app', app, '--data', data]
    const { status, stdout, stderr } = spawnSync(binary, ['auth', ...command, ...at], {
        encoding: 'utf8',
        input: 'correct horse battery staple',
        env: { ...process.env, FERROBASE_HTTP_PUBLIC_URL: PUBLIC_URL },
    })
    if (status !== 0) throw new Error(`${command.join(' ')}\n${stdout}\n${stderr}`)
    return stdout.trim()
}

const createUser = (user: string, email: string) =>
    auth([
        ...['create-user', '--id', user, '--email', email],
        ...['--role', 'member', '--password-stdin'],
    ])

async function signIn(url: string) {
    const token = auth(['token', '--user', id])
    connection = connect({ url: `${url.replace(/^http/, 'ws')}/ws`, auth: () => token })
    await untilPasses(() => expect(connection.status()).toBe('open'))
    return { id, connection }
}

function database<T>(run: (db: DatabaseSync) => T): T {
    const db = new DatabaseSync(join(data, 'db/data.sqlite'))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return run(db)
    } finally {
        db.close()
    }
}

const count = (sql: string, value: string) => database(db => Number(db.prepare(sql).get(value)?.n))

// The spread job stops at the item `stop`, which is in its last page
const HOLD_SPREAD = `CREATE TRIGGER held BEFORE INSERT ON drive_access
    WHEN (SELECT name FROM drive_items WHERE id = NEW.item) = 'stop'
    BEGIN SELECT RAISE(ABORT, 'held'); END`
// The delete job goes from the leaves, and `last` is near the top, so it is in its last page
const HOLD_DELETE = `CREATE TRIGGER held BEFORE DELETE ON drive_items WHEN OLD.name = 'last'
    BEGIN SELECT RAISE(ABORT, 'held'); END`

beforeAll(async () => {
    const build = ['build', '--app', app, '--out', built, '--no-minify']
    const { status, stderr } = spawnSync(binary, build, { encoding: 'utf8' })
    if (status !== 0) throw new Error(`the build of the app failed\n${stderr}`)
    await start()
    createUser(id, 'a@example.test')
}, 300_000)

afterAll(async () => {
    await stop()
    rmSync(data, { recursive: true, force: true })
    rmSync(built, { recursive: true, force: true })
})

const item = (values: Row): Row & { id: string } => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: id,
    ...values,
})

test('a spread and a delete for good go on after a stop, and miss no row', async () => {
    await stop()
    let user = await signIn(await start())
    const folder = await insert(user, ITEMS, item({ is_folder: true }))
    const last = item({ is_folder: true, parent: folder.id, name: 'last' })
    await insert(user, ITEMS, last)
    const inner = await insert(user, ITEMS, item({ is_folder: true, parent: last.id }))
    const many = Array.from({ length: 300 }, () => item({ parent: inner.id }))
    for (let at = 0; at < many.length; at += 100) {
        await user.connection.write(
            many.slice(at, at + 100).map(row => ({ op: 'insert' as const, collection: ITEMS, row }))
        )
    }
    const deeper = await insert(user, ITEMS, item({ is_folder: true, parent: inner.id }))
    await insert(user, ITEMS, item({ parent: deeper.id, name: 'stop' }))
    const other = newId()
    createUser(other, 'b@example.test')

    database(db => db.exec(HOLD_SPREAD))
    const grant = { id: newId(), item: folder.id, user: other, role: 'editor' }
    await insert(user, SHARES, grant)
    const rights = 'SELECT count(*) AS n FROM drive_access WHERE share = ?'
    // The first page is committed, and the page with `stop` is not
    await untilPasses(() => expect(count(rights, grant.id)).toBeGreaterThanOrEqual(200))
    await stop()
    expect(count(rights, grant.id)).toBeLessThan(305)
    database(db => db.exec('DROP TRIGGER held'))
    user = await signIn(await start())
    await untilPasses(() => expect(count(rights, grant.id)).toBe(305))
    await untilPasses(async () => {
        const [share] = await rows(user, SHARES)
        expect(share?.spread_at).toBeGreaterThan(0)
    })

    database(db => db.exec(HOLD_DELETE))
    const trashed = { trashed_at: Date.now() }
    await user.connection.write([{ op: 'update', collection: ITEMS, id: folder.id, set: trashed }])
    await user.connection.call('drive.deleteForever', { item: folder.id })
    const left = 'SELECT count(*) AS n FROM drive_items WHERE owner = ?'
    await untilPasses(() => expect(count(left, id)).toBeLessThan(100))
    await stop()
    expect(count(left, id)).toBeGreaterThan(0)
    database(db => db.exec('DROP TRIGGER held'))
    await start()
    await untilPasses(() => expect(count(left, id)).toBe(0))
}, 180_000)

const COPY_MARK = 1

/** Rows that a WebDAV COPY leaves when the server stops in it: its record and the mark. The server must be stopped. */
function cutCopy(owner: string, root: string, marked: readonly string[]) {
    database(db => {
        const mark = db.prepare('UPDATE drive_items SET trashed_at = ? WHERE id = ?')
        for (const row of marked) mark.run(COPY_MARK, row)
        db.prepare(
            `INSERT INTO _dav_copies (id, user, entry, root, mark, phase, created_at)
             VALUES (?, ?, 'drive', ?, ?, 'copy', ?)`
        ).run(newId(), owner, root, COPY_MARK, Date.now())
    })
}

/** No COPY and no walk of a roll back is left. */
const walksDone = () =>
    untilPasses(() => {
        const sql = `SELECT (SELECT count(*) FROM _dav_copies) + (SELECT count(*) FROM _dav_walks) AS n
             WHERE ? IS NOT NULL`
        expect(count(sql, '')).toBe(0)
    })

const marked = 'SELECT count(*) AS n FROM drive_items WHERE trashed_at = 1 AND owner = ?'
const present = 'SELECT count(*) AS n FROM drive_items WHERE id = ?'

/** A folder with a file, and a folder with a file below. */
async function tree(user: { id: string; connection: Connection }, owner: string) {
    const root = item({ is_folder: true, owner })
    const file = item({ parent: root.id, owner })
    const sub = item({ is_folder: true, parent: root.id, owner })
    const deep = item({ parent: sub.id, owner })
    const all = [root, file, sub, deep]
    for (const row of all) await insert(user, ITEMS, row)
    return { root, file, sub, deep, ids: all.map(row => row.id) }
}

test('a COPY that a stop cut leaves no row', async () => {
    await stop()
    let user = await signIn(await start())
    const copy = await tree(user, id)
    await stop()
    cutCopy(id, copy.root.id, copy.ids)
    user = await signIn(await start())
    await walksDone()
    expect(count(marked, id)).toBe(0)
    for (const row of copy.ids) expect(count(present, row)).toBe(0)
}, 120_000)

// A client cannot attach a file to a row of a copy that runs. The delete of the row would take that file with it
test('the roll back deletes no row that takes an attached file with it', async () => {
    await stop()
    let user = await signIn(await start())
    const root = item({ is_folder: true })
    const file = item({ parent: root.id })
    const image = item({ attached_to: file.id })
    for (const row of [root, file, image]) await insert(user, ITEMS, row)
    await stop()
    cutCopy(id, root.id, [root.id, file.id])
    user = await signIn(await start())
    await walksDone()
    for (const row of [root, file, image]) expect(count(present, row.id)).toBe(1)
}, 120_000)

// `dav` drops the walk of a disabled user, so only the job of each night removes such rows (`trash.test.ts`)
test('the roll back of `dav` does not reach the rows of a disabled user', async () => {
    await stop()
    const gone = newId()
    createUser(gone, 'd@example.test')
    const token = auth(['token', '--user', gone])
    const url = await start()
    connection = connect({ url: `${url.replace(/^http/, 'ws')}/ws`, auth: () => token })
    await untilPasses(() => expect(connection.status()).toBe('open'))
    const copy = await tree({ id: gone, connection }, gone)
    await stop()
    cutCopy(gone, copy.root.id, copy.ids)
    auth(['disable', '--user', gone])
    await start()
    await walksDone()
    expect(count(marked, gone)).toBe(4)
}, 120_000)

// The harness of the tests does not give the log of its server
test('the count of the shared rows of a write is in the log of the server', async () => {
    await stop()
    const user = await signIn(await start())
    const folder = item({ is_folder: true, name: 'private name' })
    await insert(user, ITEMS, folder)
    const other = newId()
    createUser(other, 'c@example.test')
    await insert(user, SHARES, { id: newId(), item: folder.id, user: other, role: 'editor' })
    const args = { item: folder.id, write: 'trash' }
    expect(await user.connection.call('drive.countShared', args)).toEqual({ count: 1 })
    const logged = () => lines.filter(line => line.includes('were counted'))
    await untilPasses(() => expect(logged()).toHaveLength(1))
    const [line] = logged()
    expect(line).toContain('WARN')
    expect(line).toContain(folder.id)
    expect(line).not.toContain('private name')
}, 60_000)
