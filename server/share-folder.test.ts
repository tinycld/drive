// The links of folders, and the zip of a folder: what a visitor and a user get of a tree
import { newId, type Row } from '@ferrobase/client'
import { proveShareContract } from '@tinycld/core/server/sharing/share-contract'
import { type SignedInClient, update } from '@tinycld/core/server-test-helpers'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test, vi } from 'vitest'
import {
    addressOf,
    call,
    changeLink,
    clients,
    database,
    folder,
    ITEMS,
    linkRow,
    make,
    makeLink,
    member,
    open,
    openStoredFiles,
    packageLevel,
    type Session,
    SHARE,
    server,
    share,
    shareServer,
    textFile,
    underTest,
    upload,
    visitor,
} from '../tests/share-kit'

// Two places for stream routes, so that a place that stays taken is seen
shareServer({ 'routes.streamCalls': '2' })

const PNG = Uint8Array.from(
    atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    ),
    character => character.charCodeAt(0)
)

const LINK_ANSWER = { error: { code: 'link_not_found', message: 'This link does not exist.' } }

/** `a.txt` and `sub/b.txt` in the folder `Team`, which has a link. */
async function tree(owner?: SignedInClient) {
    const alice = owner ?? (await member())
    const team = await folder(alice, 'Team')
    const a = await textFile(alice, 'a.txt', { parent: team.id })
    const sub = await folder(alice, 'sub', { parent: team.id })
    const b = await textFile(alice, 'b.txt', { parent: sub.id })
    return { alice, team, a, sub, b, ...(await makeLink(alice, team)) }
}

interface Listing {
    folder: { id: string; name: string }
    path: { id: string; name: string }[]
    items: Row[]
    next: { name: string; id: string; isFolder: boolean } | null
}

async function listed(session: Session, query: Record<string, string> = {}) {
    const answer = await session.children(query)
    expect(answer.status, await answer.clone().text()).toBe(200)
    return (await answer.json()) as Listing
}

const namesOf = async (session: Session, query: Record<string, string> = {}) =>
    (await listed(session, query)).items.map(item => item.name)

/** Marks an item as its own trash, as a client does. */
const trash = (user: SignedInClient, item: { id: string }) =>
    update(user, ITEMS, item.id, { trashed_at: Date.now() })

const markCopy = (id: string) =>
    database(db => db.prepare('UPDATE drive_items SET trashed_at = 1 WHERE id = ?').run(id))

const downloadsOf = async (user: SignedInClient, link: string) =>
    (await linkRow(user, link))?.downloads

/** The files of a zip by their paths, with their text. A folder has the text ''. */
async function unzipped(answer: Response) {
    expect(answer.status, await answer.clone().text()).toBe(200)
    const entries = unzipSync(new Uint8Array(await answer.arrayBuffer()))
    return Object.fromEntries(
        Object.entries(entries).map(([path, data]) => [path, strFromU8(data)])
    )
}

/** Asks for the address of a zip, then reads it. */
async function zipOf(session: Session, of?: string) {
    const asked = await session.zip(of)
    expect(asked.status, await asked.clone().text()).toBe(200)
    const { url } = (await asked.json()) as { url: string }
    return unzipped(await session.get(url))
}

describe('the list of a shared folder', () => {
    test('has the items of one folder, and no more than a visitor needs', async () => {
        const { alice, team, a, sub, b, token } = await tree()
        const inTrash = await textFile(alice, 'trash.txt', { parent: team.id })
        const copy = await textFile(alice, 'copy.txt', { parent: team.id })
        await textFile(alice, 'attached.txt', { parent: team.id, attached_to: a.id })
        await trash(alice, inTrash)
        markCopy(copy.id)

        const session = await open(token)
        const top = await listed(session)
        const item = (row: Row, values: Row) => ({
            id: row.id,
            name: row.name,
            mimeType: '',
            size: 0,
            updated: expect.anything(),
            ...values,
        })
        expect(top).toEqual({
            folder: { id: team.id, name: 'Team' },
            path: [{ id: team.id, name: 'Team' }],
            items: [
                item(sub, { isFolder: true }),
                item(a, { isFolder: false, mimeType: 'text/plain', size: 5 }),
            ],
            next: null,
        })
        expect(await namesOf(session, { folder: sub.id })).toEqual([b.name])
    })

    // For the path above the list, also after a reload of the page
    test('names the folders from the one of the link, and none above it', async () => {
        const alice = await member()
        const above = await folder(alice, 'Above')
        const team = await folder(alice, 'Team', { parent: above.id })
        const sub = await folder(alice, 'sub', { parent: team.id })
        const deep = await folder(alice, 'deep', { parent: sub.id })
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const { path } = await listed(session, { folder: deep.id })
        expect(path).toEqual([
            { id: team.id, name: 'Team' },
            { id: sub.id, name: 'sub' },
            { id: deep.id, name: 'deep' },
        ])
    })

    // A folder can leave the link between the check and the walk of its path. A row that is attached to an item of the
    // link and is in another folder is in that state at rest: the check takes it, and the walk does not meet the link
    test('gives no name when the path does not start at the folder of the link', async () => {
        const { alice, a, token } = await tree()
        const secret = await folder(alice, 'Secret')
        const stray = await folder(alice, 'stray', { parent: secret.id })
        database(db =>
            db.prepare('UPDATE drive_items SET attached_to = ? WHERE id = ?').run(a.id, stray.id)
        )
        const session = await open(token)
        const answer = await session.children({ folder: stray.id })
        expect([answer.status, await answer.json()]).toEqual([404, LINK_ANSWER])
    })

    test('has no folder outside the link, and no file as a folder', async () => {
        const { alice, a, sub, token } = await tree()
        const beside = await folder(alice, 'Beside')
        const session = await open(token)
        for (const of of [beside.id, a.id, newId()]) {
            const answer = await session.children({ folder: of })
            expect([answer.status, await answer.json()]).toEqual([404, LINK_ANSWER])
        }
        await trash(alice, sub)
        expect((await session.children({ folder: sub.id })).status).toBe(404)
        expect(await namesOf(session)).toEqual(['a.txt'])
    })

    test('gives 500 items in a page, in the order of the names', async () => {
        const alice = await member()
        const team = await folder(alice, 'Many')
        const name = (number: number) => `f${String(number).padStart(4, '0')}`
        database(db => {
            const add = db.prepare(
                `INSERT INTO drive_items (id, name, is_folder, owner, parent, size) VALUES (?, ?, 1, ?, ?, 0)`
            )
            for (let number = 0; number < 501; number += 1) {
                add.run(newId(), name(number), alice.id, team.id)
            }
        })
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const first = await listed(session)
        expect(first.items.map(item => item.name)).toEqual(
            Array.from({ length: 500 }, (_, number) => name(number))
        )
        const next = first.next as { name: string; id: string }
        const second = await listed(session, { name: next.name, after: next.id })
        expect(second.items.map(item => item.name)).toEqual([name(500)])
        expect(second.next).toBeNull()
    })

    test('gives the folders first, as the list of drive has, over two pages', async () => {
        const alice = await member()
        const team = await folder(alice, 'Mixed')
        const name = (number: number) => `f${String(number).padStart(4, '0')}`
        database(db => {
            const add = db.prepare(
                `INSERT INTO drive_items (id, name, is_folder, owner, parent, size) VALUES (?, ?, ?, ?, ?, 0)`
            )
            for (let number = 0; number < 500; number += 1) {
                add.run(newId(), name(number), 0, alice.id, team.id)
            }
            add.run(newId(), 'z', 1, alice.id, team.id)
        })
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const first = await listed(session)
        expect(first.items.map(item => item.name)).toEqual([
            'z',
            ...Array.from({ length: 499 }, (_, number) => name(number)),
        ])
        const next = first.next as { name: string; id: string; isFolder: boolean }
        const second = await listed(session, { name: next.name, after: next.id, kind: 'file' })
        expect(second.items.map(item => item.name)).toEqual([name(499)])
        expect(second.next).toBeNull()
    })

    test('gives small pictures of images, which open no file', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const file = await upload(alice, PNG, 'image/png', 'p.png')
        const picture = await make(alice, 'p.png', { parent: team.id, file, size: PNG.length })
        await textFile(alice, 'a.txt', { parent: team.id })
        const { link, token } = await makeLink(alice, team)
        await server.jobs.idle()
        const session = await open(token)
        const [text, image] = (await listed(session)).items
        expect(text).not.toHaveProperty('thumbUrl')
        const thumbUrl = String(image?.thumbUrl)
        expect(thumbUrl).toMatch(/^\/api\/drive\/share\/thumb\?fileToken=/)

        const small = await session.get(thumbUrl)
        expect(small.status).toBe(200)
        expect(small.headers.get('content-type')).toBe('image/webp')
        expect(small.headers.get('content-security-policy')).toBe('sandbox')
        expect(small.headers.get('cache-control')).toBe('private, no-store')
        expect((await session.get(`${thumbUrl}&size=400x0`)).status).toBe(200)

        // The ticket of a small picture is not one of the bytes of the file, and the other way round
        expect((await session.get(thumbUrl.replace('/thumb?', '/file?'))).status).toBe(401)
        const full = String(await addressOf(session, picture.id))
        expect((await session.get(full.replace('/file?', '/thumb?'))).status).toBe(401)
        expect(await downloadsOf(alice, link)).toBe(0)

        await update(alice, ITEMS, picture.id, { parent: null })
        expect((await session.get(thumbUrl)).status).toBe(404)
    })

    test('a download of one file of the folder counts one', async () => {
        const { alice, b, link, token } = await tree()
        const beside = await textFile(alice, 'beside.txt')
        const session = await open(token)
        const outside = await session.download(beside.id)
        expect([outside.status, await outside.json()]).toEqual([404, LINK_ANSWER])
        expect(await downloadsOf(alice, link)).toBe(0)

        const answer = await session.download(b.id)
        const { fileUrl } = (await answer.json()) as { fileUrl: string }
        expect(await (await session.get(fileUrl)).text()).toBe('b.txt')
        expect(await downloadsOf(alice, link)).toBe(1)
    })

    test('the contract: a file in a subfolder, and a move of the folder that holds it', async () => {
        await proveShareContract(async () => {
            const { alice, sub, b, link, token } = await tree()
            const moveOut = () => update(alice, ITEMS, sub.id, { parent: null })
            return underTest({ owner: alice, link, token, record: b.id }, { moveOut })
        })
    })

    // `drive.moveTree` writes the rows in its own transaction, so a link is asked at once
    test('a move by drive.moveTree takes a file out of the link and another in', async () => {
        const { alice, team, a, token } = await tree()
        const other = await textFile(alice, 'other.txt')
        const session = await open(token)
        const address = String(await addressOf(session, a.id))
        const move = (item: { id: string }, parent: string | null) =>
            call(alice, 'drive.moveTree', { items: [item.id], write: 'move', parent })

        await move(a, null)
        await move(other, team.id)
        expect((await session.get(address)).status).toBe(404)
        expect(await addressOf(session, a.id)).toBeNull()
        expect(await addressOf(session, other.id)).not.toBeNull()
        expect(await namesOf(session)).toEqual(['sub', 'other.txt'])
    })

    test('a move to the trash by drive.moveTree closes a link, and a link below the folder', async () => {
        const { alice, team, b, token } = await tree()
        const ofFile = await makeLink(alice, b)
        const session = await open(token)
        await call(alice, 'drive.moveTree', { items: [team.id], write: 'trash' })
        for (const of of [token, ofFile.token]) {
            const { status, body } = await open(of)
            expect([status, body]).toEqual([404, LINK_ANSWER])
        }
        expect((await session.children()).status).toBe(404)
    })

    test('an item beside the folder opens nothing', async () => {
        const { alice, token } = await tree()
        const beside = await folder(alice, 'Beside')
        const other = await textFile(alice, 'other.txt', { parent: beside.id })
        const ofOther = await makeLink(alice, other)
        const session = await open(token)
        const own = await open(ofOther.token)
        expect(await addressOf(own, other.id)).not.toBeNull()
        expect(await addressOf(session, other.id)).toBeNull()
        expect((await session.download(other.id)).status).toBe(404)
        expect((await session.zip(beside.id)).status).toBe(404)
    })
})

describe('the zip of a link', () => {
    test('has each file one time, with its folders, and counts one download', async () => {
        const { alice, team, sub, link, token } = await tree()
        await folder(alice, 'empty', { parent: sub.id })
        const gone = await textFile(alice, 'gone.txt', { parent: team.id })
        const copy = await textFile(alice, 'copy.txt', { parent: sub.id })
        await trash(alice, gone)
        markCopy(copy.id)
        const session = await open(token)
        const asked = await session.zip()
        const { url } = (await asked.json()) as { url: string }
        expect(url).toMatch(/^\/api\/drive\/zip\?token=[A-Za-z0-9]{64}$/)

        const head = await session.get(url, { method: 'HEAD' })
        expect(head.status).toBe(200)
        const answer = await session.get(url)
        expect(answer.headers.get('content-type')).toBe('application/zip')
        expect(answer.headers.get('content-disposition')).toBe(
            `attachment; filename="Team.zip"; filename*=UTF-8''Team.zip`
        )
        expect(answer.headers.get('cache-control')).toBe('private, no-store')
        expect(await unzipped(answer)).toEqual({
            'a.txt': 'a.txt',
            'sub/': '',
            'sub/b.txt': 'b.txt',
            'sub/empty/': '',
        })
        expect(await downloadsOf(alice, link)).toBe(1)
        expect(await zipOf(session, sub.id)).toEqual({ 'b.txt': 'b.txt', 'empty/': '' })
        expect(await downloadsOf(alice, link)).toBe(2)
    })

    test('the address works one time, also for two requests at one time', async () => {
        const { token } = await tree()
        const session = await open(token)
        const address = async () => ((await (await session.zip()).json()) as { url: string }).url
        const url = await address()
        const [first, second] = await Promise.all([session.get(url), session.get(url)])
        expect([first.status, second.status].sort()).toEqual([200, 404])
        await Promise.all([first.arrayBuffer(), second.arrayBuffer()])
        const late = await session.get(url)
        expect(late.status).toBe(404)
        expect(await late.json()).toMatchObject({ error: { code: 'zip_not_found' } })
        for (const wrong of ['a'.repeat(64), 'a'.repeat(600), '']) {
            expect((await session.get(`/api/drive/zip?token=${wrong}`)).status).toBe(404)
        }
    })

    test('is the tree of the time of its start', async () => {
        const { alice, a, link, token } = await tree()
        const session = await open(token)
        const { url } = (await (await session.zip()).json()) as { url: string }
        await trash(alice, a)
        expect(await unzipped(await session.get(url))).toEqual({ 'sub/': '', 'sub/b.txt': 'b.txt' })

        const again = (await (await session.zip()).json()) as { url: string }
        await changeLink(alice, link, { isActive: false })
        expect((await session.get(again.url)).status).toBe(410)
    })

    test('no name leaves the zip, and equal names get their own path', async () => {
        const { alice, team, a, token } = await tree()
        const other = await textFile(alice, 'x.txt', { parent: team.id })
        const third = await textFile(alice, 'y.txt', { parent: team.id })
        // WebDAV keeps a name as a client sends it
        database(db => {
            const rename = db.prepare('UPDATE drive_items SET name = ? WHERE id = ?')
            rename.run('../../up', a.id)
            rename.run('caf\u00e9', other.id)
            rename.run('cafe\u0301', third.id)
        })
        const paths = Object.keys(await zipOf(await open(token)))
        expect(paths.sort()).toEqual(
            ['.._.._up', 'caf\u00e9', 'caf\u00e9 (1)', 'sub/', 'sub/b.txt'].sort()
        )
    })

    test('a file that does not open gives a line, and the others are there', async () => {
        const { a, token } = await tree()
        database(db =>
            db.prepare('UPDATE drive_items SET file = ? WHERE id = ?').run(newId(), a.id)
        )
        const files = await zipOf(await open(token))
        expect(files['sub/b.txt']).toBe('b.txt')
        expect(files).not.toHaveProperty('a.txt')
        expect(files['_download_errors.txt']).toContain('a.txt: the file did not open')
    })

    test('refuses a folder that is too large, with the reason, and counts nothing', async () => {
        const alice = await member()
        const add = (parent: string, ids: string[], isFolder: boolean) =>
            database(db => {
                const insert = db.prepare(
                    'INSERT INTO drive_items (id, name, is_folder, owner, parent, size) VALUES (?, ?, ?, ?, ?, 0)'
                )
                db.exec('BEGIN')
                for (const id of ids) insert.run(id, id, isFolder ? 1 : 0, alice.id, parent)
                db.exec('COMMIT')
            })
        const refusalOf = async (of: Row & { id: string }) => {
            const { link, token } = await makeLink(alice, of)
            const answer = await (await open(token)).zip()
            const body = (await answer.json()) as { error: { code: string; message: string } }
            expect(await downloadsOf(alice, link)).toBe(0)
            return [answer.status, body.error.message]
        }
        const start = 'This folder is too large to download at once.'

        const wide = await folder(alice, 'wide')
        add(
            wide.id,
            Array.from({ length: 2_001 }, () => newId()),
            true
        )
        expect(await refusalOf(wide)).toEqual([
            400,
            `${start} It has more than 2,000 files and folders.`,
        ])

        const heavy = await folder(alice, 'heavy')
        const big = await textFile(alice, 'big', { parent: heavy.id })
        await server.jobs.idle()
        database(db =>
            db
                .prepare('UPDATE drive_items SET size = ? WHERE id = ?')
                .run(500 * 1024 * 1024 + 1, big.id)
        )
        expect(await refusalOf(heavy)).toEqual([400, `${start} Its files are more than 500 MB.`])

        const deep = await folder(alice, 'deep')
        let parent = deep.id
        for (let level = 0; level < 65; level += 1) {
            const id = newId()
            add(parent, [id], true)
            parent = id
        }
        expect(await refusalOf(deep)).toEqual([
            400,
            `${start} Its folders are more than 64 levels deep.`,
        ])
    })

    test('a visitor who stops in the middle closes the file and frees the place', async () => {
        const alice = await member()
        const team = await folder(alice, 'Big')
        const bytes = new Uint8Array(30 * 1024 * 1024)
        const file = await upload(alice, bytes, 'application/octet-stream', 'big.bin')
        await make(alice, 'big.bin', { parent: team.id, file, size: bytes.length })
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const started = async () => {
            const { url } = (await (await session.zip()).json()) as { url: string }
            const stop = new AbortController()
            const answer = await session.get(url, { signal: stop.signal })
            expect(answer.status).toBe(200)
            await answer.body?.getReader().read()
            return stop
        }
        // The server has two places: each round needs both again
        for (let round = 0; round < 3; round += 1) {
            const running = [await started(), await started()]
            // The list of open files must see the file, or its absence below says nothing
            expect(openStoredFiles()).not.toEqual([])
            for (const stop of running) stop.abort()
            await vi.waitFor(() => expect(openStoredFiles()).toEqual([]))
        }
    })
})

describe('the zip of a user', () => {
    const zipAs = async (user: SignedInClient, item: string) => {
        const answer = await user.fetch('/api/drive/zip', {
            method: 'POST',
            body: JSON.stringify({ item }),
        })
        if (answer.status !== 200) return answer.status
        const { url } = (await answer.json()) as { url: string }
        return unzipped(await visitor()(url))
    }

    test('has only what the user can read, also deep in the tree', async () => {
        const [alice, bob, stranger] = [await member(), await member(), await member()]
        const team = await folder(alice, 'Team')
        await textFile(alice, 'a.txt', { parent: team.id })
        const inTrash = await textFile(alice, 'gone.txt', { parent: team.id })
        await share(alice, team, { user: bob.id, role: 'editor' })
        await server.jobs.idle()
        const sub = await folder(bob, 'sub', { parent: team.id })
        const ofBob = await textFile(bob, 'bob.txt', { parent: sub.id })
        const trashedByBob = await textFile(bob, 'old.txt', { parent: sub.id })
        await server.jobs.idle()
        await trash(alice, inTrash)
        await trash(bob, trashedByBob)

        const all = { 'a.txt': 'a.txt', 'sub/': '', 'sub/bob.txt': 'bob.txt' }
        expect(await zipAs(alice, team.id)).toEqual(all)
        expect(await zipAs(bob, team.id)).toEqual(all)
        expect(await zipAs(bob, ofBob.id)).toEqual({ 'bob.txt': 'bob.txt' })
        expect(await zipAs(stranger, team.id)).toBe(404)
        expect(await zipAs(alice, inTrash.id)).toBe(404)
        expect(await zipAs(alice, newId())).toBe(404)
    })

    // The folder gives the user no row of the file any more, so the rules of the user refuse it
    test('has no nested file that the user lost the row of, and not its name', async () => {
        const [alice, bob] = [await member(), await member()]
        const team = await folder(alice, 'Team')
        await textFile(alice, 'a.txt', { parent: team.id })
        const sub = await folder(alice, 'sub', { parent: team.id })
        const secret = await textFile(alice, 'secret.txt', { parent: sub.id })
        await share(alice, team, { user: bob.id })
        await server.jobs.idle()
        database(db =>
            db
                .prepare('DELETE FROM drive_access WHERE item = ? AND user = ?')
                .run(secret.id, bob.id)
        )
        const asked = await bob.fetch('/api/drive/zip', {
            method: 'POST',
            body: JSON.stringify({ item: team.id }),
        })
        const { url } = (await asked.json()) as { url: string }
        const answer = await visitor()(url)
        const bytes = new Uint8Array(await answer.arrayBuffer())
        expect(Object.keys(unzipSync(bytes))).toEqual(['a.txt', 'sub/'])
        // The names of a zip are plain text in it
        expect(Buffer.from(bytes).toString('latin1')).not.toContain('secret')
    })

    // A guest has no row of the package level, and reads what is shared with them
    test('gives a guest, and a member with readonly, what they can read', async () => {
        const [alice, bob] = [await member(), await member()]
        const guest = await clients.signIn('guest')
        const team = await folder(alice, 'Team')
        await textFile(alice, 'a.txt', { parent: team.id })
        await share(alice, team, { user: guest.id })
        await share(alice, team, { user: bob.id })
        await server.jobs.idle()
        await packageLevel(bob, 'readonly')
        expect(await zipAs(guest, team.id)).toEqual({ 'a.txt': 'a.txt' })
        expect(await zipAs(bob, team.id)).toEqual({ 'a.txt': 'a.txt' })
    })

    test('needs a signed-in user', async () => {
        const { team } = await tree()
        const answer = await visitor()('/api/drive/zip', {
            method: 'POST',
            body: JSON.stringify({ item: team.id }),
        })
        expect([401, 403]).toContain(answer.status)
    })

    // The old content goes to a version as a new file, so the file of the start does not open any more
    test('a file that is replaced while the zip runs gives a line', async () => {
        const alice = await member()
        const team = await folder(alice, 'Team')
        const bytes = new Uint8Array(30 * 1024 * 1024)
        const big = await upload(alice, bytes, 'application/octet-stream', 'a.bin')
        await make(alice, 'a.bin', { parent: team.id, file: big, size: bytes.length })
        const last = await textFile(alice, 'z.txt', { parent: team.id })
        const { token } = await makeLink(alice, team)
        const session = await open(token)
        const { url } = (await (await session.zip()).json()) as { url: string }
        const answer = await session.get(url)
        const reader = (answer.body as ReadableStream<Uint8Array>).getReader()
        const chunks = [(await reader.read()).value as Uint8Array]
        await call(alice, 'drive.replaceFile', { item: last.id, file: await upload(alice, 'new') })
        for (let step = await reader.read(); !step.done; step = await reader.read()) {
            chunks.push(step.value)
        }
        const files = unzipSync(new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer()))
        expect(Object.keys(files)).toEqual(['a.bin', '_download_errors.txt'])
        expect(strFromU8(files['_download_errors.txt'] as Uint8Array)).toContain(
            'z.txt: the file did not open'
        )
        expect(files['a.bin']?.length).toBe(bytes.length)
    })

    test('the route of the zip has no session of a link', async () => {
        const answer = await visitor()(`${SHARE}/zip`, { method: 'POST', body: '{}' })
        expect(answer.status).toBe(401)
    })
})

// The rule of a name is of a new name only: an item with an old one stays usable
test('a file with an old name that has "/" keeps its versions', async () => {
    const alice = await member()
    const item = await textFile(alice, 'old.txt')
    database(db => db.prepare("UPDATE drive_items SET name = 'a/b.txt' WHERE id = ?").run(item.id))
    await call(alice, 'drive.snapshot', { item: item.id, label: 'First' })
    await call(alice, 'drive.replaceFile', { item: item.id, file: await upload(alice, 'new') })
    const first = database(db =>
        db.prepare('SELECT id FROM drive_versions WHERE item = ? ORDER BY number').get(item.id)
    ) as { id: string }
    await call(alice, 'drive.restoreVersion', { item: item.id, version: first.id })
    expect(
        database(db => db.prepare('SELECT name FROM drive_items WHERE id = ?').get(item.id))
    ).toEqual({ name: 'a/b.txt' })
})
