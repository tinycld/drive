// The limit of the streams of one link and of one user that run at one time. The server has 16 places for stream
// answers for all packages together (G232 of Ferrobase), so one link must not take all of them
import { truncateSync } from 'node:fs'
import type { SignedInClient } from '@tinycld/core/server-test-helpers'
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import {
    addressOf,
    database,
    folder,
    linkRow,
    make,
    makeLink,
    member,
    open,
    openStoredFiles,
    type Session,
    server,
    shareServer,
    textFile,
    upload,
    visitor,
} from '../tests/share-kit'

shareServer()

// Larger than the buffers between the server and the test, so that a stream that nothing reads stays open
const BIG = 30 * 1024 * 1024

const stops: (() => void)[] = []
afterEach(async () => {
    for (const stop of stops.splice(0)) stop()
    await vi.waitFor(() => expect(openStoredFiles()).toEqual([]))
})

/** Starts a download and reads only its first part. Each visitor has a network of its own. */
async function hold(address: string, get = visitor()) {
    const stop = new AbortController()
    const answer = await get(address, { signal: stop.signal })
    const reader = answer.status === 200 ? answer.body?.getReader() : undefined
    const first = await reader?.read()
    stops.push(() => stop.abort())
    return {
        status: answer.status,
        answer,
        stop: () => stop.abort(),
        /** All bytes. It rejects when the server cuts the answer. */
        async rest() {
            let bytes = first?.value?.length ?? 0
            for (;;) {
                const step = await reader?.read()
                if (!step || step.done) return bytes
                bytes += step.value.length
            }
        },
    }
}

async function statusOf(address: string, get = visitor()) {
    const held = await hold(address, get)
    held.stop()
    return held.status
}

const bigFile = async (owner: SignedInClient, name: string, parent: string) => {
    const file = await upload(owner, new Uint8Array(BIG), 'application/octet-stream', name)
    return make(owner, name, { parent, file, size: BIG })
}

async function zipAddress(session: Session) {
    const asked = await session.zip()
    return ((await asked.json()) as { url: string }).url
}

/** A link of a folder with a large file and a small one, and the addresses of both. */
async function bigLink() {
    const owner = await member()
    const team = await folder(owner, 'Team')
    const big = await bigFile(owner, 'big.bin', team.id)
    const small = await textFile(owner, 'small.txt', { parent: team.id })
    const { link, token } = await makeLink(owner, team)
    const session = await open(token)
    const address = String(await addressOf(session, big.id))
    const smallAddress = String(await addressOf(session, small.id))
    return { owner, team, link, token, session, big, small, address, smallAddress }
}

/** Makes each delete of a key of `kv` fail that starts with `prefix`, until the end of the test. */
function failDeletes(prefix: 'stream:' | 'zip:') {
    database(db =>
        db.exec(`CREATE TRIGGER stub_kept BEFORE DELETE ON _kv WHEN old.key LIKE '${prefix}%'
            BEGIN SELECT RAISE(ABORT, 'stub'); END`)
    )
    let isOn = true
    const stop = () => {
        if (isOn) database(db => db.exec('DROP TRIGGER stub_kept'))
        isOn = false
    }
    onTestFinished(stop)
    return stop
}

const eightOf = (address: string) => Promise.all(Array.from({ length: 8 }, () => hold(address)))

describe('the streams of one link', () => {
    test('the 9th is refused, and the 8 go on', async () => {
        const { session, address, smallAddress } = await bigLink()
        // Asked while a place is free: the request of a zip is refused with none
        const zip = await zipAddress(session)
        const eight = await eightOf(address)
        expect(eight.map(held => held.status)).toEqual(Array(8).fill(200))
        const ninth = await visitor()(address)
        expect([ninth.status, await ninth.json()]).toEqual([
            429,
            {
                error: {
                    code: 'too_many_downloads',
                    message:
                        'Too many downloads run at this time. Wait until one of them ends, then try again.',
                },
            },
        ])
        // A zip is a stream of the link too
        expect(await statusOf(zip)).toBe(429)
        // A small file takes no place
        expect(await (await visitor()(smallAddress)).text()).toBe('small.txt')
        for (const held of eight) expect(await held.rest()).toBe(BIG)
        expect(await statusOf(address)).toBe(200)
    })

    // The page shows the text then: a browser that gets the refusal at the GET only says that the download failed
    test('a download of a large file is refused at the request, and does not count', async () => {
        const { owner, link, session, address, big, small } = await bigLink()
        const eight = await eightOf(address)
        const before = (await linkRow(owner, link))?.downloads
        const refused = await session.download(big.id)
        expect([refused.status, (await refused.json()) as object]).toMatchObject([
            429,
            { error: { code: 'too_many_downloads' } },
        ])
        expect((await linkRow(owner, link))?.downloads).toBe(before)
        expect((await session.download(small.id)).status).toBe(200)
        for (const held of eight) held.stop()
    })

    test('a zip and a preview are refused at the request, with the same text', async () => {
        const { owner, link, session, address, big, small } = await bigLink()
        const eight = await eightOf(address)
        const before = (await linkRow(owner, link))?.downloads
        const FULL = { error: { code: 'too_many_downloads' } }
        for (const asked of [await session.zip(), await session.preview(big.id)]) {
            expect([asked.status, (await asked.json()) as object]).toMatchObject([429, FULL])
        }
        expect((await linkRow(owner, link))?.downloads).toBe(before)
        expect((await session.preview(small.id)).status).toBe(200)
        // A new address for a viewer that is open: its GET tells the place
        expect((await session.addresses([big.id])).status).toBe(200)
        for (const held of eight) held.stop()
    })

    // The page of one file has no request for its preview, so the document says it
    test('the document of a large file says that it has no free place', async () => {
        const owner = await member()
        const team = await folder(owner, 'Team')
        const file = await bigFile(owner, 'alone.bin', team.id)
        const session = await open((await makeLink(owner, file)).token)
        const document = async () => (await (await session.document()).json()) as object
        expect(await document()).not.toHaveProperty('isBusy')
        const eight = await eightOf(String(await addressOf(session, file.id)))
        expect(await document()).toMatchObject({ isBusy: true })
        for (const held of eight) held.stop()
    })

    // So that one visitor cannot close a link for all
    test('one network has 4 places of a link, and a refused request takes none', async () => {
        const { session, address } = await bigLink()
        const one = visitor()
        const four = await Promise.all(Array.from({ length: 4 }, () => hold(address, one)))
        expect(four.map(held => held.status)).toEqual(Array(4).fill(200))
        for (let count = 0; count < 5; count += 1) expect(await statusOf(address, one)).toBe(429)
        expect(await statusOf(await zipAddress(session), one)).toBe(429)
        // The other networks have the other 4 places of the link
        const others = await Promise.all(Array.from({ length: 4 }, () => hold(address)))
        expect(others.map(held => held.status)).toEqual(Array(4).fill(200))
        expect(await statusOf(address)).toBe(429)
    })

    test('a place that cannot be freed does not make a complete download fail', async () => {
        const { session, address } = await bigLink()
        failDeletes('stream:')
        expect(await (await hold(address)).rest()).toBe(BIG)
        const zip = await hold(await zipAddress(session))
        expect(await zip.rest()).toBeGreaterThan(BIG)
    })

    test('20 requests at one time do not all pass', async () => {
        const { address } = await bigLink()
        const all = await Promise.all(Array.from({ length: 20 }, () => hold(address)))
        const statuses = all.map(held => held.status).sort()
        expect(statuses).toEqual([...Array(8).fill(200), ...Array(12).fill(429)])
    })

    test('a stop of the visitor frees the place, for a file and for a zip', async () => {
        const { session, address } = await bigLink()
        const [first, ...others] = await eightOf(address)
        first?.stop()
        const zip = await vi.waitFor(async () => {
            const held = await hold(await zipAddress(session))
            expect(held.status).toBe(200)
            return held
        })
        expect(others.map(held => held.status)).toEqual(Array(7).fill(200))
        expect(await statusOf(address)).toBe(429)
        zip.stop()
        await vi.waitFor(async () => expect(await statusOf(address)).toBe(200))
    })

    test('a stream that ends, and a zip that ends, frees its place', async () => {
        const { session, address } = await bigLink()
        const seven = await Promise.all(Array.from({ length: 7 }, () => hold(address)))
        for (let round = 0; round < 2; round += 1) {
            const zip = await hold(await zipAddress(session))
            expect(zip.status).toBe(200)
            await zip.rest()
        }
        expect(seven.map(held => held.status)).toEqual(Array(7).fill(200))
    })

    test('a stream that fails frees its place', async () => {
        const { owner, team, session, address } = await bigLink()
        // Other bytes than those of the other large file, so that it is a file of its own on the disk
        const bytes = new Uint8Array(BIG).fill(1)
        const file = await upload(owner, bytes, 'application/octet-stream', 'lost.bin')
        const lost = await make(owner, 'lost.bin', { parent: team.id, file, size: BIG })
        const held = await hold(String(await addressOf(session, lost.id)))
        const [path] = openStoredFiles()
        // The disk lost the bytes while the answer runs
        truncateSync(String(path), 0)
        await expect(held.rest()).rejects.toThrow()
        const eight = await eightOf(address)
        expect(eight.map(one => one.status)).toEqual(Array(8).fill(200))
    })

    // The places of streams that died: no stream of these runs, so no end of a stream can free them
    test('a place of a stream that never ended is free at the end of its time', async () => {
        const { link, token, address } = await bigLink()
        const leases = () =>
            database(db =>
                db.prepare('SELECT * FROM _kv WHERE key LIKE ?').all(`stream:link:${link}:%`)
            )
        const eight = await eightOf(address)
        const taken = leases()
        for (const held of eight) held.stop()
        await vi.waitFor(() => expect(leases()).toEqual([]))
        // The rows as the streams took them, as when a stream dies and frees nothing
        database(db => {
            for (const row of taken) {
                const marks = Object.keys(row).map(() => '?')
                const insert = `INSERT INTO _kv (${Object.keys(row)}) VALUES (${marks})`
                db.prepare(insert).run(...Object.values(row))
            }
        })
        expect(await statusOf(address)).toBe(429)
        await server.clock.advance(10 * 60_000)
        // The ticket of the address ended too, and the address of a zip asks for a new one
        const again = await zipAddress(await open(token))
        expect(await statusOf(again)).toBe(200)
    })

    test('two links have their own places', async () => {
        const one = await bigLink()
        const two = await bigLink()
        await eightOf(one.address)
        expect(await statusOf(one.address)).toBe(429)
        expect(await statusOf(two.address)).toBe(200)
    })
})

describe('the zips of one user', () => {
    const addressAs = async (user: SignedInClient, item: string) => {
        const asked = await user.fetch('/api/drive/zip', {
            method: 'POST',
            body: JSON.stringify({ item }),
        })
        return ((await asked.json()) as { url: string }).url
    }

    test('a throw after the place is taken frees it', async () => {
        const one = await bigLink()
        const address = await addressAs(one.owner, one.team.id)
        const stop = failDeletes('zip:')
        for (let count = 0; count < 8; count += 1) expect(await statusOf(address)).toBe(500)
        stop()
        expect(await statusOf(address)).toBe(200)
    })

    test('the 9th waits, its address stays good, and another user has own places', async () => {
        const one = await bigLink()
        const two = await bigLink()
        const eight: Awaited<ReturnType<typeof hold>>[] = []
        for (let count = 0; count < 8; count += 1) {
            eight.push(await hold(await addressAs(one.owner, one.team.id)))
        }
        expect(eight.map(held => held.status)).toEqual(Array(8).fill(200))
        const ninth = await addressAs(one.owner, one.team.id)
        expect(await statusOf(ninth)).toBe(429)
        // The link of the same folder has its own places
        expect(await statusOf(one.address)).toBe(200)
        expect(await statusOf(await addressAs(two.owner, two.team.id))).toBe(200)
        eight[0]?.stop()
        await vi.waitFor(async () => expect(await statusOf(ninth)).toBe(200))
    })
})
