// A person with no account signs in at a link with a code by email, and gets the role of the link on the item
import { newId, type Row } from '@ferrobase/client'
import { rows, type SignedInClient, update } from '@tinycld/core/server-test-helpers'
import { describe, expect, test } from 'vitest'
import {
    adminChange,
    changeLink,
    clients,
    database,
    folder,
    ITEMS,
    makeLink,
    member,
    open,
    SHARE,
    SHARES,
    server,
    shareServer,
    textFile,
    visitor,
} from '../tests/share-kit'

shareServer()

const address = () => `guest-${newId().toLowerCase()}@example.org`

/** A file of a new owner, with a link of the role. */
async function linked(role = 'commentor') {
    const owner = await member()
    const team = await folder(owner, 'Team')
    const file = await textFile(owner, 'plan.txt', { parent: team.id })
    const beside = await textFile(owner, 'beside.txt', { parent: team.id })
    const { link, token } = await makeLink(owner, file, { role })
    return { owner, team, file, beside, link, token }
}

/** The page of a link, as a browser of the app opens it. */
async function page(token: string) {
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
    return {
        askCode: (email: string) => post('code', { email }),
        verify: (id: unknown, code: string, name?: string) =>
            post('verify', { id: String(id), code, ...(name && { name }) }),
    }
}

async function mailsTo(email: string) {
    return server.mail({ to: email.trim().toLowerCase() })
}

async function codeOf(email: string) {
    const mail = (await mailsTo(email)).at(-1)
    return String(/\b\d{6}\b/.exec(String(mail?.text))?.[0])
}

const wrongOf = (code: string) => (code === '000000' ? '000001' : '000000')

/** The whole way of one visitor: the code by mail, then the verify. */
async function signIn(token: string, email: string, name?: string) {
    const visit = await page(token)
    const asked = await visit.askCode(email)
    expect(asked.status, JSON.stringify(asked.body)).toBe(200)
    return visit.verify(asked.body.id, await codeOf(email), name)
}

interface Answer {
    accessToken: string
    user: { id: string; role: string; email: string; name: string }
    session: { kind: string; package: string }
}

async function signedIn(token: string, email: string, name?: string) {
    const { status, body } = await signIn(token, email, name)
    expect(status, JSON.stringify(body)).toBe(200)
    return body as unknown as Answer
}

const fetchAs = (answer: Answer, path: string) =>
    server.fetch(path, { headers: { authorization: `Bearer ${answer.accessToken}` } })

const userOf = (email: string) =>
    database(db =>
        db
            .prepare('SELECT id, role FROM users WHERE email = ? AND deleted = 0')
            .all(email.trim().toLowerCase())
    )

const sharesOf = (user: string) =>
    database(db => db.prepare('SELECT item, role FROM drive_shares WHERE user = ?').all(user)) as {
        item: string
        role: string
    }[]

const rightsOf = (user: string) =>
    database(db =>
        db.prepare('SELECT item, role, can_write FROM drive_access WHERE user = ?').all(user)
    ) as { item: string; role: string; can_write: number }[]

const emailOf = async (user: SignedInClient) =>
    String((await server.records.get('users', user.id))?.email)

const INVALID_CODE = {
    status: 400,
    body: {
        error: {
            code: 'invalid_code',
            message: 'This code is not valid or has ended. Ask for a new one.',
        },
    },
}

const FULL_SIGN_IN = { status: 403, body: { error: { code: 'full_sign_in' } } }

describe('a guest by code', () => {
    test('a commentor link gives a guest that can comment and not edit', async () => {
        const { owner, file, beside, token } = await linked('commentor')
        const email = address()
        const answer = await signedIn(token, email, 'Nia')
        expect(answer.user).toMatchObject({ role: 'guest', email, name: 'Nia' })
        expect(answer.session).toMatchObject({ kind: 'package', package: 'drive' })
        const { id } = answer.user
        expect(sharesOf(id)).toEqual([{ item: file.id, role: 'commentor' }])
        expect(rightsOf(id)).toEqual([{ item: file.id, role: 'commentor', can_write: 0 }])
        const stored = (await rows(owner, ITEMS)).find(row => row.id === file.id)?.file
        expect((await fetchAs(answer, `/api/files/${stored}`)).status).toBe(200)
        const other = (await rows(owner, ITEMS)).find(row => row.id === beside.id)?.file
        expect((await fetchAs(answer, `/api/files/${other}`)).status).toBe(404)
    })

    test('an editor link gives one that can edit', async () => {
        const { file, token } = await linked('editor')
        const answer = await signedIn(token, address())
        expect(rightsOf(answer.user.id)).toEqual([{ item: file.id, role: 'editor', can_write: 1 }])
    })

    test('a viewer link gives no code', async () => {
        const { token } = await linked('viewer')
        const email = address()
        const visit = await page(token)
        const refusal = { status: 400, body: { error: { code: 'no_sign_in' } } }
        expect(await visit.askCode(email)).toMatchObject(refusal)
        expect(await visit.verify(newId(), '123456')).toMatchObject(refusal)
        expect(await mailsTo(email)).toEqual([])
    })

    test('a code never opens a session of a member', async () => {
        const { file, token } = await linked()
        const people = [
            await member(),
            await clients.signIn('admin'),
            await clients.signIn('owner'),
        ]
        for (const person of people) {
            const before = await server.records.get('users', person.id)
            const { status, body } = await signIn(token, await emailOf(person))
            expect({ status, body }).toMatchObject(FULL_SIGN_IN)
            expect(body).not.toHaveProperty('accessToken')
            expect(sharesOf(person.id).filter(row => row.item === file.id)).toEqual([])
            expect(await server.records.get('users', person.id)).toMatchObject({
                role: before?.role,
            })
        }
    })

    test('a guest with a second factor signs in only in full', async () => {
        const { token } = await linked()
        const email = address()
        const first = await signedIn(token, email)
        database(db =>
            db
                .prepare(
                    'INSERT INTO _totp (user, secret, confirmed_at, tries, last_step) VALUES (?, ?, ?, 0, 0)'
                )
                .run(first.user.id, new Uint8Array(40), Date.now())
        )
        expect(await signIn(token, email)).toMatchObject(FULL_SIGN_IN)
    })

    test('the same address on a second link gives the same user, also in capitals', async () => {
        const one = await linked()
        const two = await linked('editor')
        const email = address()
        const first = await signedIn(one.token, email)
        const second = await signedIn(two.token, `  ${email.toUpperCase()} `, 'Other name')
        expect(second.user).toMatchObject({ id: first.user.id, name: first.user.name, email })
        expect(userOf(email)).toHaveLength(1)
        expect(sharesOf(first.user.id)).toEqual(
            expect.arrayContaining([
                { item: one.file.id, role: 'commentor' },
                { item: two.file.id, role: 'editor' },
            ])
        )
        expect(sharesOf(first.user.id)).toHaveLength(2)
    })

    test('a stronger share stays, and a weaker one gets the role of the link', async () => {
        const { owner, file, link, token } = await linked('commentor')
        const email = address()
        const guest = await signedIn(token, email)
        const shareRow = (await rows(owner, SHARES)).find(row => row.user === guest.user.id)
        const roleNow = () => sharesOf(guest.user.id)[0]?.role

        await update(owner, SHARES, String(shareRow?.id), { role: 'editor' })
        await signedIn(token, email)
        expect(roleNow()).toBe('editor')

        await update(owner, SHARES, String(shareRow?.id), { role: 'viewer' })
        await signedIn(token, email)
        expect(roleNow()).toBe('commentor')
        expect(rightsOf(guest.user.id)).toMatchObject([{ item: file.id, role: 'commentor' }])

        // A change of the link changes no share. The next code gives the new role, when it is stronger
        await changeLink(owner, link, { role: 'editor' })
        expect(roleNow()).toBe('commentor')
        await signedIn(token, email)
        expect(roleNow()).toBe('editor')
        await changeLink(owner, link, { role: 'commentor' })
        await signedIn(token, email)
        expect(roleNow()).toBe('editor')
    })

    test('the close and the end of a link keep the share, and give no new one', async () => {
        const { owner, file, link, token } = await linked()
        const guest = await signedIn(token, address())
        const late = address()
        const visit = await page(token)
        const asked = await visit.askCode(late)
        const code = await codeOf(late)
        await changeLink(owner, link, { isActive: false })
        expect((await visit.verify(asked.body.id, code)).status).toBe(410)
        expect((await visit.askCode(address())).status).toBe(410)
        expect(userOf(late)).toEqual([])
        expect(sharesOf(guest.user.id)).toEqual([{ item: file.id, role: 'commentor' }])
    })

    test('a code is for one link', async () => {
        const one = await linked()
        const two = await linked()
        const email = address()
        const visit = await page(one.token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        expect(await (await page(two.token)).verify(asked.body.id, code)).toEqual(INVALID_CODE)
        expect(userOf(email)).toEqual([])
        expect((await visit.verify(asked.body.id, code)).status).toBe(200)
    })

    test('a wrong code gives no user, and the sixth try waits', async () => {
        const { token } = await linked()
        const email = address()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        for (let tries = 0; tries < 5; tries += 1) {
            expect(await visit.verify(asked.body.id, wrongOf(code))).toEqual(INVALID_CODE)
        }
        // The code ended: also the right one does not pass
        expect(await visit.verify(asked.body.id, code)).toEqual(INVALID_CODE)
        expect(userOf(email)).toEqual([])
    })

    test('a used code and a code of nobody have one answer', async () => {
        const { token } = await linked()
        const email = address()
        const visit = await page(token)
        const first = await visit.askCode(email)
        const used = await codeOf(email)
        expect((await visit.verify(first.body.id, used)).status).toBe(200)
        expect(await visit.verify(first.body.id, used)).toEqual(INVALID_CODE)
        expect(await visit.verify(newId(), used)).toEqual(INVALID_CODE)
        expect(await visit.verify(newId(), 'no code')).toEqual(INVALID_CODE)
    })

    test('the request of a code answers each address the same', async () => {
        const { token } = await linked()
        const disabled = await member()
        const disabledEmail = await emailOf(disabled)
        await adminChange(disabled, { disabled: true })
        const addresses = [address(), await emailOf(await member()), disabledEmail]
        const visit = await page(token)
        for (const email of addresses) {
            const { status, body } = await visit.askCode(email)
            expect([status, Object.keys(body)]).toEqual([200, ['id']])
            expect(await mailsTo(email), email).toHaveLength(1)
        }
    })

    test('a disabled user gets no session and no share', async () => {
        const { token } = await linked()
        const other = await linked()
        const email = address()
        const guest = await signedIn(other.token, email)
        await adminChange(guest.user, { disabled: true })
        expect(await signIn(token, email)).toEqual(INVALID_CODE)
        expect(sharesOf(guest.user.id)).toHaveLength(1)
    })

    // The server keeps no address of a deleted user, so the address is that of a new person
    test('a removed person gets nothing of the old account', async () => {
        const { token } = await linked()
        const other = await linked()
        const email = address()
        const old = await signedIn(other.token, email)
        const gone = await clients.signIn('owner')
        const deleted = await gone.fetch(`/api/auth/admin/users/${old.user.id}`, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        expect(deleted.status, await deleted.clone().text()).toBe(200)
        const next = await signedIn(token, email)
        expect(next.user.id).not.toBe(old.user.id)
        expect(sharesOf(next.user.id)).toHaveLength(1)
        expect(sharesOf(old.user.id)).toEqual([])
    })

    // The server of a demo must send no mail to an address that a visitor types
    test('a link of a demo user gives no code', async () => {
        const { owner, token } = await linked()
        database(db =>
            db.prepare("UPDATE users SET demo_package = 'drive' WHERE id = ?").run(owner.id)
        )
        const email = address()
        expect(await (await page(token)).askCode(email)).toMatchObject({
            status: 400,
            body: { error: { code: 'no_sign_in' } },
        })
        expect(await mailsTo(email)).toEqual([])
    })

    test('a code for one address has a limit', async () => {
        const { token } = await linked()
        const email = address()
        const statuses: number[] = []
        for (let count = 0; count < 11; count += 1) {
            statuses.push((await (await page(token)).askCode(email)).status)
        }
        expect(statuses.at(-1)).toBe(429)
        expect(await mailsTo(email)).toHaveLength(statuses.filter(status => status === 200).length)
    })

    test('an address that is no address gets no code', async () => {
        const { token } = await linked()
        const { status, body } = await (await page(token)).askCode('not an address')
        expect(status).toBe(400)
        expect(body).toMatchObject({ error: { code: 'invalid_request' } })
    })

    test('a folder link gives no code', async () => {
        const owner = await member()
        const { token } = await makeLink(owner, await folder(owner, 'Team'))
        expect(await (await page(token)).askCode(address())).toMatchObject({
            status: 400,
            body: { error: { code: 'no_sign_in' } },
        })
    })

    // Last: it moves the clock of the server past the end of each access token
    test('an old code has the answer of a wrong one', async () => {
        const { token } = await linked()
        const email = address()
        const asked = await (await page(token)).askCode(email)
        const old = await codeOf(email)
        await server.clock.advance(15 * 60_000 + 1)
        expect(await (await page(token)).verify(asked.body.id, old)).toEqual(INVALID_CODE)
    })
})
