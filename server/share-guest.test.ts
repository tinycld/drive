// A person with no account signs in at a link with a code by email, and gets the role of the link on the item
import { connect, newId, type Row } from '@ferrobase/client'
import { createAuth, memoryStorage } from '@ferrobase/client/auth'
import { rows, type SignedInClient, update } from '@tinycld/core/server-test-helpers'
import { MOST_SHARED_IN_A_ROLE_CHANGE } from '@tinycld/drive/shared/limits'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import {
    adminChange,
    call,
    changeLink,
    clients,
    database,
    folder,
    ITEMS,
    makeLink,
    member,
    open,
    refused,
    SHARE,
    SHARES,
    server,
    shareServer,
    textFile,
    upload,
    visitor,
} from '../tests/share-kit'

// A test server does not count the limits of Ferrobase on sign-ins without this setting
shareServer({ 'test.throttles': 'on' })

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

/** The guest as the app has it after the sign-in: its session for the routes and for the sync connection. */
async function clientOf({ accessToken, user }: Answer): Promise<SignedInClient> {
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => accessToken })
    onTestFinished(() => connection.close())
    await vi.waitFor(() => expect(connection.status()).toBe('open'))
    const authorization = `Bearer ${accessToken}`
    const asGuest = (path: string, init: RequestInit = {}) =>
        server.fetch(path, { ...init, headers: { ...init.headers, authorization } })
    return { id: user.id, connection, fetch: asGuest }
}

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

    // The share gives the write of the item. The level of a guest in drive is a second condition of a write of drive,
    // which only a row of a manager gives
    test('an editor link gives one that can edit the file, and no other', async () => {
        const { owner, file, beside, token } = await linked('editor')
        const answer = await signedIn(token, address())
        expect(rightsOf(answer.user.id)).toEqual([{ item: file.id, role: 'editor', can_write: 1 }])

        const guest = await clientOf(answer)
        const replace = async (item: { id: string }) =>
            call(guest, 'drive.replaceFile', {
                item: item.id,
                file: await upload(guest, 'written by the guest'),
            })
        const fileOf = async (item: { id: string }) =>
            (await rows(owner, ITEMS)).find(row => row.id === item.id)?.file
        const before = await fileOf(file)
        await replace(file)
        expect(await fileOf(file)).not.toBe(before)
        await expect(replace(beside)).rejects.toMatchObject(refused('package_no_access'))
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
        // A refused session leaves no share
        const other = await linked()
        expect(await signIn(other.token, email)).toMatchObject(FULL_SIGN_IN)
        expect(sharesOf(first.user.id)).toHaveLength(1)
    })

    const liveSessionsOf = (user: string) =>
        database(db =>
            db
                .prepare('SELECT count(*) AS n FROM _sessions WHERE user = ? AND ended_at IS NULL')
                .get(user)
        )

    /** Each user of the organization then needs a second factor, until the end of the test. */
    async function requireMfa() {
        const auth = createAuth({
            url: server.url,
            storage: memoryStorage(),
            plainStorage: memoryStorage(),
        })
        await auth.signIn('admin@tinycld.org', 'AdminPass1234!')
        await auth.reauth({ password: 'AdminPass1234!' })
        await auth.admin.updateSettings({ requireMfa: true })
        onTestFinished(async () => {
            await auth.admin.updateSettings({ requireMfa: false })
        })
    }

    // The account of the first verify stays (G234 of Ferrobase): it has no share and no session
    test('with a second factor for all, a code gives no share, and one account for one address', async () => {
        const { token } = await linked()
        const email = address()
        await requireMfa()
        expect(await signIn(token, email)).toMatchObject(FULL_SIGN_IN)
        expect(await signIn(token, email)).toMatchObject(FULL_SIGN_IN)
        const users = userOf(email) as { id: string }[]
        expect(users).toHaveLength(1)
        const id = String(users[0]?.id)
        expect(sharesOf(id)).toEqual([])
        expect(liveSessionsOf(id)).toEqual({ n: 0 })
    })

    test('a session that the server cannot write asks for a new code, and leaves no share', async () => {
        const { token } = await linked()
        const email = address()
        database(db =>
            db.exec(`CREATE TRIGGER stub_no_session BEFORE INSERT ON _sessions
                BEGIN SELECT RAISE(ABORT, 'stub'); END`)
        )
        onTestFinished(() => database(db => db.exec('DROP TRIGGER stub_no_session')))
        expect(await signIn(token, email)).toMatchObject({
            status: 503,
            body: { error: { code: 'sign_in_failed' } },
        })
        const [user] = userOf(email) as { id: string }[]
        expect(sharesOf(String(user?.id))).toEqual([])
    })

    test('a share that fails gives no session that works', async () => {
        const { token } = await linked()
        const email = address()
        database(db =>
            db.exec(`CREATE TRIGGER stub_no_share BEFORE INSERT ON drive_shares
                BEGIN SELECT RAISE(ABORT, 'stub'); END`)
        )
        onTestFinished(() => database(db => db.exec('DROP TRIGGER stub_no_share')))
        const answer = await signIn(token, email)
        expect(answer.status, JSON.stringify(answer.body)).toBe(500)
        expect(answer.body).not.toHaveProperty('accessToken')
        const [user] = userOf(email) as { id: string }[]
        expect(liveSessionsOf(String(user?.id))).toEqual({ n: 0 })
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

    /** As many attached files of `file` as one role change takes, each with the row of the share. No screen makes so many. */
    function attachMany(owner: string, file: string, user: string) {
        database(db => {
            const share = db.prepare('SELECT id FROM drive_shares WHERE user = ?').get(user)
            db.exec('BEGIN IMMEDIATE')
            const item = db.prepare(
                'INSERT INTO drive_items (id, name, is_folder, attached_to, owner, size) VALUES (?, ?, 0, ?, ?, 0)'
            )
            const right = db.prepare(
                "INSERT INTO drive_access (id, item, share, user, role, can_write) VALUES (?, ?, ?, ?, 'viewer', 0)"
            )
            for (let at = 0; at < MOST_SHARED_IN_A_ROLE_CHANGE; at += 1) {
                const id = newId()
                item.run(id, `Attached ${id}`, file, owner)
                right.run(newId(), id, String(share?.id), user)
            }
            db.exec('COMMIT')
        })
    }

    test('a role that a share of very many files cannot take is refused with no session', async () => {
        // Its three mails must not fill the minute of the tests below
        await newMailMinute()
        const { owner, file, token } = await linked('editor')
        const email = address()
        const guest = await signedIn(token, email)
        const shareRow = (await rows(owner, SHARES)).find(row => row.user === guest.user.id)
        await update(owner, SHARES, String(shareRow?.id), { role: 'viewer' })
        attachMany(owner.id, file.id, guest.user.id)
        const before = liveSessionsOf(guest.user.id)

        expect(await signIn(token, email)).toEqual({
            status: 409,
            body: {
                error: {
                    code: 'too_many_shared_items',
                    message:
                        'This file has too many attached files to give you more rights. Tell the person who sent the link.',
                },
            },
        })

        expect(sharesOf(guest.user.id)).toMatchObject([{ role: 'viewer' }])
        expect(liveSessionsOf(guest.user.id)).toEqual(before)
        // A guest with no share gets one: a new share has no bound
        const other = await signedIn(token, address())
        expect(sharesOf(other.user.id)).toMatchObject([{ role: 'editor' }])
    })

    // A person who was a member and is a guest now can own the item. No screen changes a role or an owner here
    test('a guest who owns the item signs in and gets no share of it', async () => {
        const { file, token } = await linked('editor')
        const email = address()
        const guest = await signedIn((await linked()).token, email)
        database(db =>
            db.prepare('UPDATE drive_items SET owner = ? WHERE id = ?').run(guest.user.id, file.id)
        )

        const answer = await signedIn(token, email)

        expect(answer.user.id).toBe(guest.user.id)
        expect(sharesOf(guest.user.id).map(share => share.item)).not.toContain(file.id)
        // The own link of a guest is closed, so nobody signs in there
        database(db =>
            db
                .prepare('UPDATE drive_share_links SET owner = ? WHERE item = ?')
                .run(guest.user.id, file.id)
        )
        expect((await open(token)).status).toBe(410)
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

    test('a link that expires keeps the share, and gives no new one', async () => {
        const { file, link, token } = await linked()
        const guest = await signedIn(token, address())
        const late = address()
        const visit = await page(token)
        const asked = await visit.askCode(late)
        const code = await codeOf(late)
        database(db =>
            db.prepare('UPDATE drive_share_links SET expires_at = 1 WHERE id = ?').run(link)
        )
        expect((await visit.verify(asked.body.id, code)).status).toBe(410)
        expect((await visit.askCode(address())).status).toBe(410)
        expect(userOf(late)).toEqual([])
        expect(sharesOf(guest.user.id)).toEqual([{ item: file.id, role: 'commentor' }])
    })

    test.each([
        ['commentor', 'editor'],
        ['editor', 'commentor'],
    ])('the link is %s at the send and %s at the verify: the second counts', async (sent, now) => {
        const { owner, file, link, token } = await linked(sent)
        const email = address()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        await changeLink(owner, link, { role: now })
        // A lower role ends the session of the page, so the page opens the link again. The code stays
        const { status, body } = await (await page(token)).verify(asked.body.id, code)
        expect(status, JSON.stringify(body)).toBe(200)
        const { user } = body as unknown as Answer
        expect(sharesOf(user.id)).toEqual([{ item: file.id, role: now }])
    })

    test('a link that became a viewer link after the send gives no session', async () => {
        const { owner, link, token } = await linked()
        const email = address()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        await changeLink(owner, link, { role: 'viewer' })
        expect(await (await page(token)).verify(asked.body.id, code)).toMatchObject({
            status: 400,
            body: { error: { code: 'no_sign_in' } },
        })
        expect(userOf(email)).toEqual([])
    })

    test('two redeems of one code at the same time give one session', async () => {
        const { token } = await linked()
        const email = address()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        const answers = await Promise.all([
            visit.verify(asked.body.id, code),
            visit.verify(asked.body.id, code),
        ])
        expect(answers.map(answer => answer.status).sort()).toEqual([200, 400])
        const [guest] = userOf(email) as { id: string }[]
        const sessions = database(db =>
            db.prepare('SELECT count(*) AS n FROM _sessions WHERE user = ?').get(String(guest?.id))
        )
        expect(sessions).toEqual({ n: 1 })
    })

    // The name comes after the code, and a name that Ferrobase refuses must not use up the code
    test('a name that the server refuses keeps the code', async () => {
        const { token } = await linked()
        const email = address()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        const names = ['\u{1f469}\u200d\u{1f4bb}', 'a\u0000b', 'a\u202eb', 'x'.repeat(201)]
        for (const name of names) {
            expect(await visit.verify(asked.body.id, code, name), name).toMatchObject({
                status: 400,
                body: { error: { code: 'invalid_name' } },
            })
        }
        expect((await visit.verify(asked.body.id, code, 'Nia')).status).toBe(200)
    })

    // A state that no screen makes: the server keeps the address for the sign-in of a user who has another one
    test('an address that the server cannot give to a new user has a clear answer', async () => {
        const { token } = await linked()
        const other = await member()
        const email = address()
        database(db =>
            db.prepare('UPDATE _credentials SET email = ? WHERE user = ?').run(email, other.id)
        )
        expect(await signIn(token, email)).toMatchObject({
            status: 409,
            body: { error: { code: 'address_in_use' } },
        })
    })

    // The mail limit of the package is 30 codes a minute, for all tests of the file
    const newMailMinute = () => server.clock.advance(60_000)

    /**
     * Uses the network of one visitor for 9 sign-ins and `asks` more codes, and then proves the address of a code that
     * the visitor asked for first. A sign-in counts 3: its code mail, its user and its session.
     */
    async function verifyOnBusyNetwork(token: string, email: string, asks: number) {
        await newMailMinute()
        const visit = await page(token)
        const asked = await visit.askCode(email)
        const code = await codeOf(email)
        for (let count = 0; count < 9; count += 1) {
            const other = address()
            const { body } = await visit.askCode(other)
            expect((await visit.verify(body.id, await codeOf(other))).status).toBe(200)
        }
        for (let count = 0; count < asks; count += 1) {
            expect((await visit.askCode(address())).status).toBe(200)
        }
        return visit.verify(asked.body.id, code)
    }

    const TOO_MANY = { status: 429, body: { error: { code: 'too_many_requests' } } }

    // Ferrobase takes 30 code mails, new users and sessions of one network in 15 minutes, all together. Here 30 are
    // used before the new user
    test('the limit of a network on new users has a clear answer', async () => {
        const { token } = await linked()
        const email = address()
        expect(await verifyOnBusyNetwork(token, email, 2)).toMatchObject(TOO_MANY)
        expect(userOf(email)).toEqual([])
    })

    // 29 are used, so the new user passes and its session does not
    test('the limit of a network on sessions has a clear answer', async () => {
        const { token } = await linked()
        const email = address()
        expect(await verifyOnBusyNetwork(token, email, 1)).toMatchObject(TOO_MANY)
        const users = userOf(email) as { id: string }[]
        expect(users).toHaveLength(1)
        expect(sharesOf(String(users[0]?.id))).toEqual([])
        await newMailMinute()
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
        // The page then offers no sign-in
        const document = await (await open(token)).document()
        expect(await document.json()).toMatchObject({ hasNoCode: true })
    })

    // Ferrobase stops at 5 code mails of one address in 15 minutes. The limit of core is 10 requests a minute, so the
    // 11th request has the answer of core. A server with a higher limit of Ferrobase has only the limit of core
    test('a code for one address has two limits', async () => {
        await newMailMinute()
        const { token } = await linked()
        const email = address()
        const session = await open(token)
        const headers = { 'X-Share-Token': String(session.body.sessionToken), Origin: server.url }
        const get = visitor()
        const answers: [number, string | null][] = []
        const texts: (string | undefined)[] = []
        for (let count = 0; count < 11; count += 1) {
            const answer = await get(`${SHARE}/code`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ email }),
            })
            answers.push([answer.status, answer.headers.get('retry-after')])
            const body = (await answer.json()) as { error?: { message: string } }
            texts.push(body.error?.message)
        }
        expect(answers).toEqual([
            ...Array(5).fill([200, null]),
            ...Array(5).fill([429, '900']),
            [429, '60'],
        ])
        expect(await mailsTo(email)).toHaveLength(5)
        // The page shows the text of the server, so it names the time to wait
        expect(texts[5]).toBe('Too many codes or tries. Wait 15 minutes and try again.')
    })

    // A label of more than 63 bytes: zod takes it, and Ferrobase does not
    test('an address that Ferrobase refuses gets no code and no server error', async () => {
        const { token } = await linked()
        const answer = await (await page(token)).askCode(`a@${'b'.repeat(64)}.org`)
        expect(answer).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } })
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
