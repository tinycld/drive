// The limit of the streams of one link and of one user that run at one time. The server has 16 places for stream
// answers for all packages together (G232 of Ferrobase), so one link must not take all of them
import { truncateSync } from 'node:fs'
import type { SignedInClient } from '@tinycld/core/server-test-helpers'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    addressOf,
    folder,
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

/** Starts a download and reads only its first part. */
async function hold(address: string) {
    const stop = new AbortController()
    const answer = await visitor()(address, { signal: stop.signal })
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

async function statusOf(address: string) {
    const held = await hold(address)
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
    const { token } = await makeLink(owner, team)
    const session = await open(token)
    const address = String(await addressOf(session, big.id))
    const smallAddress = String(await addressOf(session, small.id))
    return { owner, team, token, session, address, smallAddress }
}

const eightOf = (address: string) => Promise.all(Array.from({ length: 8 }, () => hold(address)))

describe('the streams of one link', () => {
    test('the 9th is refused, and the 8 go on', async () => {
        const { session, address, smallAddress } = await bigLink()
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
        expect(await statusOf(await zipAddress(session))).toBe(429)
        // A small file takes no place
        expect(await (await visitor()(smallAddress)).text()).toBe('small.txt')
        for (const held of eight) expect(await held.rest()).toBe(BIG)
        expect(await statusOf(address)).toBe(200)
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

    test('a place of a stream that never ended is free at the end of its time', async () => {
        const { token, address, team } = await bigLink()
        await eightOf(address)
        expect(await statusOf(address)).toBe(429)
        await server.clock.advance(10 * 60_000)
        // The ticket of the address ended too
        const again = await open(token)
        const listed = await again.children({ folder: team.id })
        const [big] = ((await listed.json()) as { items: { id: string }[] }).items
        expect(await statusOf(String(await addressOf(again, String(big?.id))))).toBe(200)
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
