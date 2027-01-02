// The helpers of the server tests of the public links, for `server/share-*.test.ts`. Only Vitest loads this file
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, mkdtempSync, readdirSync, readlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newId, type Row } from '@ferrobase/client'
import type { ShareUnderTest } from '@tinycld/core/server/sharing/share-contract'
import {
    insert,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, vi } from 'vitest'

export const ITEMS = 'drive/items'
export const SHARES = 'drive/shares'
export const LINKS = 'drive/share_links'
export const SHARE = '/api/drive/share'

export const refused = (reason: string) => ({ code: 'rejected', reason })

const temporary = mkdtempSync(join(tmpdir(), 'drive-share-'))
export let server: TestServer
export let clients: ReturnType<typeof testClients>
export let manager: SignedInClient

/**
 * Starts one server for the tests of the file, and stops it after them. `start` is for a test that needs another app,
 * or an environment of its own: a value that it stubs goes away after the start.
 */
export function shareServer(
    settings: Record<string, string> = {},
    start = (all: Record<string, string>) => startCoreServer('test', all)
) {
    beforeAll(async () => {
        vi.stubEnv('TMPDIR', temporary)
        // Each visitor of these tests has an address of its own, so that the limits of one network do not add up
        const proxy = { 'http.trustedProxy': '127.0.0.1/32' }
        server = await start({ ...proxy, ...settings }).finally(() => vi.unstubAllEnvs())
        clients = testClients(server)
        manager = await clients.signIn('owner')
    })

    afterAll(async () => {
        clients?.close()
        await server?.stop()
        rmSync(temporary, { recursive: true, force: true })
    })
}

/** The stored files that the server holds open now. Linux has them in `/proc`, macOS gives them with `lsof`. */
export function openStoredFiles(): string[] {
    const descriptors = `/proc/${server.pid}/fd`
    const targetOf = (name: string) => {
        try {
            return readlinkSync(join(descriptors, name))
        } catch {
            // Closed between the list and the read
            return ''
        }
    }
    const paths = existsSync(descriptors)
        ? readdirSync(descriptors).map(targetOf)
        : execFileSync('lsof', ['-p', String(server.pid), '-Fn'], { encoding: 'utf8' })
              .split('\n')
              .map(line => line.slice(1))
    const own = basename(temporary)
    // `<data>/files` has the bytes of the stored files
    return paths.filter(path => path.includes(own) && path.includes('/files/'))
}

/** For a state that no screen makes, such as a link that ended. No rule and no hook runs. */
export function database<T>(run: (db: DatabaseSync) => T): T {
    const [path] = globSync('*/db/data.sqlite', { cwd: temporary })
    const db = new DatabaseSync(join(temporary, String(path)))
    try {
        db.exec('PRAGMA busy_timeout = 20000')
        return run(db)
    } finally {
        db.close()
    }
}

export const member = () => clients.signIn('member')

export async function upload(
    user: SignedInClient,
    content: string | Uint8Array<ArrayBuffer>,
    type = 'text/plain',
    name = 'a.txt'
): Promise<string> {
    // raw write: a server test has no screen
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': type, 'x-file-name': name },
        body: content,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

export async function make(owner: SignedInClient, name: string, values: Row = {}) {
    const row = { id: newId(), name, is_folder: false, owner: owner.id, ...values }
    return insert(owner, ITEMS, row)
}
export const folder = (owner: SignedInClient, name: string, values: Row = {}) =>
    make(owner, name, { is_folder: true, ...values })
export const textFile = async (owner: SignedInClient, name: string, values: Row = {}) =>
    make(owner, name, { file: await upload(owner, name), size: name.length, ...values })

export const share = (owner: SignedInClient, item: { id: string }, values: Row) =>
    insert(owner, SHARES, { id: newId(), item: item.id, role: 'viewer', ...values })

export const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>

export const makeLink = async (user: SignedInClient, item: { id: string }, more: Row = {}) => {
    const answer = await call(user, 'drive.makeLink', { item: item.id, role: 'viewer', ...more })
    return answer as unknown as { link: string; token: string }
}
export const changeLink = (user: SignedInClient, link: string, change: Row) =>
    call(user, 'drive.changeLink', { link, ...change })

export const linkRow = async (user: SignedInClient, id: string) =>
    (await rows(user, LINKS)).find(row => row.id === id)

export const packageLevel = (user: SignedInClient, access: string) =>
    insert(manager, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'drive', access })

let visitors = 0
/** The requests of one visitor, with no account. */
export function visitor() {
    visitors += 1
    const address = `10.${Math.floor(visitors / 250)}.${visitors % 250}.1`
    return (path: string, init: RequestInit = {}) =>
        fetch(`${server.url}${path}`, {
            ...init,
            headers: { 'X-Forwarded-For': address, ...init.headers },
        })
}

export async function open(token: string) {
    const get = visitor()
    const answer = await get(`${SHARE}/open`, { method: 'POST', body: JSON.stringify({ token }) })
    const body = (await answer.json()) as Row
    const headers = { 'X-Share-Token': String(body.sessionToken ?? '') }
    const post = (path: string, args?: Row) =>
        get(`${SHARE}${path}`, {
            method: 'POST',
            headers,
            ...(args && { body: JSON.stringify(args) }),
        })
    return {
        status: answer.status,
        body,
        get,
        document: () => get(`${SHARE}/document`, { headers }),
        download: (record?: string) => post('/download', record ? { record } : undefined),
        addresses: (records: string[]) => post('/addresses', { records }),
        /** The first address of a preview. */
        preview: (record: string) => post('/addresses', { records: [record], isPreview: true }),
        children: (query: Record<string, string> = {}) =>
            get(`${SHARE}/children?${new URLSearchParams(query)}`, { headers }),
        zip: (of?: string) => post('/zip', of ? { folder: of } : {}),
    }
}

const REFUSED = [401, 404, 410]

export type Session = Awaited<ReturnType<typeof open>>

export async function addressOf(session: Session, record: string): Promise<string | null> {
    // A link that is closed gives no session
    if (REFUSED.includes(session.status)) return null
    const answer = await session.addresses([record])
    if (REFUSED.includes(answer.status)) return null
    expect(answer.status, await answer.clone().text()).toBe(200)
    const [address] = (await answer.json()) as (string | null)[]
    return address ?? null
}

export async function adminChange(user: { id: string }, change: Row) {
    // raw write: a server test has no screen
    const answer = await manager.fetch(`/api/auth/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(change),
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
}

export interface Shared {
    owner: SignedInClient
    link: string
    token: string
    record: string
}

const ONE_FILE = 'A link of one file opens that file, wherever it is. The folder links move files.'

/**
 * A share for the contract of core. `trashed` is the item that goes to the trash: the record, or what holds it.
 * `suspend` is what an admin does to the owner of the link. `moveOut` takes the record out of a shared folder.
 */
export async function underTest(
    { owner, link, token, record }: Shared,
    {
        trashed = record,
        suspend = { disabled: true } as Row,
        moveOut = ONE_FILE as ShareUnderTest['changes']['moveOut'],
    } = {}
): Promise<ShareUnderTest> {
    const session = await open(token)
    expect(session.status).toBe(200)
    return {
        record,
        addressOf: id => addressOf(session, id),
        open: address => session.get(address),
        changes: {
            moveOut,
            trash: () => update(owner, ITEMS, trashed, { trashed_at: Date.now() }),
            replaceFile: async () =>
                call(owner, 'drive.replaceFile', {
                    item: record,
                    file: await upload(owner, 'new'),
                }),
            close: () => changeLink(owner, link, { isActive: false }),
            end: async () =>
                database(db =>
                    db.prepare('UPDATE drive_share_links SET expires_at = 1 WHERE id = ?').run(link)
                ),
            remove: async () =>
                database(db => db.prepare('DELETE FROM drive_share_links WHERE id = ?').run(link)),
            suspendOwner: () => adminChange(owner, suspend),
        },
    }
}

export async function fileLink(owner?: SignedInClient): Promise<Shared> {
    const user = owner ?? (await member())
    const file = await textFile(user, `${newId()}.txt`)
    return { owner: user, record: file.id, ...(await makeLink(user, file)) }
}
