import { spawnSync } from 'node:child_process'
import { globSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connect } from '@ferrobase/client'
import { rows, startCoreServer, type TestServer } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest'
import { FILES, FOLDERS, SHARED_FOLDER, sharedNames, TRASHED } from '../shared/seed-data'

const root = resolve(import.meta.dirname, '../../..')
const binary = process.env.FERROBASE_BIN ?? resolve(root, '../ferrobase/ferrobase')
const TABLES = [
    'drive_items',
    'drive_shares',
    'drive_access',
    'drive_item_state',
    'drive_versions',
    'drive_share_links',
]

let server: TestServer

beforeAll(async () => {
    server = await startCoreServer()
})

afterAll(async () => {
    await server?.stop()
})

/** A seeded user with an open connection. The test closes it. */
async function signInAs(email: string) {
    const { id, token, fetch } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    onTestFinished(() => connection.close())
    return { id, connection, fetch }
}

/** The number of rows of each table of drive. */
function counts(data: string) {
    const [path] = globSync('db/data.sqlite', { cwd: data })
    const database = new DatabaseSync(join(data, String(path)), { readOnly: true })
    try {
        return Object.fromEntries(
            TABLES.map(table => [
                table,
                Number(database.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n),
            ])
        )
    } finally {
        database.close()
    }
}

test('the seed runs two times and gives the same rows', () => {
    const data = mkdtempSync(join(tmpdir(), 'drive-seed-'))
    const seed = () => {
        const { status, stderr } = spawnSync(
            binary,
            ['seed', '--env', 'test', '--data', data, '--app', root],
            {
                encoding: 'utf8',
                env: { ...process.env, FERROBASE_HTTP_PUBLIC_URL: 'http://127.0.0.1' },
            }
        )
        expect(status, stderr).toBe(0)
        return counts(data)
    }
    try {
        const first = seed()
        expect(seed()).toEqual(first)
        expect(first).toMatchObject({
            drive_items: FOLDERS.length + 1 + FILES.length,
            drive_versions: 1,
            drive_share_links: 1,
        })
        expect(first.drive_access).toBeGreaterThan(0)
    } finally {
        rmSync(data, { recursive: true, force: true })
    }
})

// The token of a seed is not a secret, so a server that people reach gets no link
test('an environment that is not a test gets no share link', () => {
    const data = mkdtempSync(join(tmpdir(), 'drive-seed-'))
    try {
        const { status, stderr } = spawnSync(
            binary,
            ['seed', '--env', 'dev', '--data', data, '--app', root],
            {
                encoding: 'utf8',
                env: { ...process.env, FERROBASE_HTTP_PUBLIC_URL: 'http://127.0.0.1' },
            }
        )
        expect(status, stderr).toBe(0)
        expect(counts(data)).toMatchObject({ drive_share_links: 0, drive_versions: 1 })
    } finally {
        rmSync(data, { recursive: true, force: true })
    }
})

test('the collaborator reads the shared items and no other', async () => {
    const collaborator = await signInAs('collaborator@tinycld.org')
    const seen = await rows(collaborator, 'drive/items')
    expect(seen.map(row => row.name).sort()).toEqual([...sharedNames()].sort())
})

test('the seed has one item in the trash, and files with their bytes', async () => {
    const owner = await signInAs('user@tinycld.org')
    const items = await rows(owner, 'drive/items')
    const trashed = items.filter(row => row.trashed_at !== null)
    expect(trashed.map(row => row.name)).toEqual([TRASHED.name])
    const shared = items.find(row => row.name === SHARED_FOLDER.name)
    expect(items.filter(row => row.parent === shared?.id)).toHaveLength(2)
    const hippo = items.find(row => row.name === 'Hippo.jpg')
    const answer = await owner.fetch(`/api/files/${hippo?.file}`)
    expect(answer.status).toBe(200)
    expect((await answer.arrayBuffer()).byteLength).toBe(hippo?.size)
})
