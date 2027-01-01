// What needs another app than that of core: a seat rule of a package, and the log of the server. The app is a copy with
// core, drive and the fixture package `drivestub`
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import { startServer } from '@ferrobase/client/testing'
import { describe, expect, test, vi } from 'vitest'
import { appWithStub, stubBinary } from '../tests/app-with-stub'
import {
    database,
    folder,
    makeLink,
    member,
    open,
    SHARE,
    server,
    shareServer,
    textFile,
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
