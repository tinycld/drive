// What needs the log of the server or a seat rule of a package. So the app is not that of core: it is a copy with core,
// drive and the fixture package `drivestub`
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import { startServer } from '@ferrobase/client/testing'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { appWithStub, stubBinary } from '../tests/app-with-stub'
import {
    addressOf,
    database,
    folder,
    make,
    makeLink,
    member,
    open,
    SHARE,
    server,
    shareServer,
    textFile,
    upload,
    visitor,
} from '../tests/share-kit'

let app: ReturnType<typeof appWithStub>
let logFile: string

// The harness gives no log of a server, so the program that it starts writes the log to a file and then is the server
shareServer({}, settings => {
    app = appWithStub()
    logFile = join(app.dir, 'server.log')
    const binary = join(app.dir, 'ferrobase-with-log')
    const program = `#!/bin/sh\nexec "${stubBinary()}" "$@" 2>>"${logFile}"\n`
    writeFileSync(binary, program, { mode: 0o755 })
    return startServer({ app: app.dir, env: 'test', binary, settings })
})

const linesWith = (text: string) =>
    readFileSync(logFile, 'utf8')
        .split('\n')
        .filter(line => line.includes(text))

/** The code of a link by mail and its verify, for an address that starts with `start`. */
async function signInAs(start: string) {
    const owner = await member()
    const file = await textFile(owner, 'plan.txt')
    const { token } = await makeLink(owner, file, { role: 'commentor' })
    const email = `${start}-${newId().toLowerCase()}@example.org`
    const session = await open(token)
    const headers = { 'X-Share-Token': String(session.body.sessionToken), Origin: server.url }
    const get = visitor()
    const post = async (path: string, body: Row) => {
        const answer = await get(`${SHARE}/${path}`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        })
        return { status: answer.status, body: (await answer.json()) as Row }
    }
    const asked = await post('code', { email })
    const [mail] = await server.mail({ to: email })
    const code = String(/\b\d{6}\b/.exec(String(mail?.text))?.[0])
    const answer = await post('verify', { id: asked.body.id, code })
    const users = database(db => db.prepare('SELECT id FROM users WHERE email = ?').all(email))
    return { answer, users }
}

describe('a seat rule that stops a new guest', () => {
    test('a refusal has its own text, and not that of the rule', async () => {
        const { answer, users } = await signInAs('no-place')
        expect(answer).toEqual({
            status: 403,
            body: {
                error: {
                    code: 'no_seat',
                    message:
                        'This organization has no place for a new guest. Tell the person who sent the link.',
                },
            },
        })
        expect(users).toEqual([])
    })

    // Ferrobase gives server code `server_error` for a rule that fails, and not `seat_check_failed` (G235)
    test('a rule that fails asks for a new code, and the log has the step', async () => {
        const { answer, users } = await signInAs('broken-check')
        expect(answer).toEqual({
            status: 503,
            body: {
                error: {
                    code: 'sign_in_failed',
                    message: 'The sign-in did not work. Ask for a new code and try again.',
                },
            },
        })
        expect(users).toEqual([])
        await vi.waitFor(() => expect(linesWith('sign_in_failed')).toHaveLength(1))
        const [line] = linesWith('sign_in_failed')
        expect(line).toContain('server_error')
        expect(line).not.toContain('broken-check-')
    })
})

describe('a row of a zip with no folder', () => {
    test('the server writes one line with the count', async () => {
        const owner = await member()
        const team = await folder(owner, 'Team')
        const sub = await folder(owner, 'sub', { parent: team.id })
        await textFile(owner, 'one.txt', { parent: sub.id })
        await textFile(owner, 'two.txt', { parent: sub.id })
        // A state that no screen makes: an item with items in it is no folder
        database(db => db.prepare('UPDATE drive_items SET is_folder = 0 WHERE id = ?').run(sub.id))
        const asked = await owner.fetch('/api/drive/zip', {
            method: 'POST',
            body: JSON.stringify({ item: team.id }),
        })
        expect(asked.status, await asked.clone().text()).toBe(200)
        await vi.waitFor(() => expect(linesWith('rows_without_folder')).toHaveLength(1))
        const [line] = linesWith('rows_without_folder')
        expect(line).toMatch(/count\D+2/)
        expect(line).toContain(team.id)
        expect(linesWith('row_without_folder')).toEqual([])
    })
})

describe('a place of a stream that cannot be freed', () => {
    // A key of a place has the network of the visitor, and no log has a network
    test('the log has the link, and no key', async () => {
        // A file above 1 MiB is a stream, and takes a place
        const size = 2 * 1024 * 1024
        const owner = await member()
        const team = await folder(owner, 'Team')
        const file = await upload(
            owner,
            new Uint8Array(size),
            'application/octet-stream',
            'big.bin'
        )
        const big = await make(owner, 'big.bin', { parent: team.id, file, size })
        const { link, token } = await makeLink(owner, team)
        const address = String(await addressOf(await open(token), big.id))
        database(db =>
            db.exec(`CREATE TRIGGER stub_kept BEFORE DELETE ON _kv WHEN old.key LIKE 'stream:%'
                BEGIN SELECT RAISE(ABORT, 'stub'); END`)
        )
        onTestFinished(() => database(db => db.exec('DROP TRIGGER stub_kept')))
        expect((await (await visitor()(address)).arrayBuffer()).byteLength).toBe(size)
        await vi.waitFor(() => expect(linesWith('place_not_freed')).toHaveLength(1))
        const [line] = linesWith('place_not_freed')
        expect(line).toContain(link)
        expect(line).not.toContain('stream:')
        expect(line).not.toContain(':net:')
    })
})
