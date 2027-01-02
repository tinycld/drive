// The words and the picture that a job makes of the file of an item
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const ITEMS = 'drive/items'
const TEXTS = 'drive/item_texts'
const MEGABYTE = 1024 * 1024

const asset = (name: string) =>
    new Uint8Array(readFileSync(join(resolve(import.meta.dirname, '../seed-assets'), name)))

let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    manager = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const member = () => clients.signIn('member')

async function upload(user: SignedInClient, body: string | Uint8Array): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        // As a browser says the type of a file of text
        headers: {
            'content-type': typeof body === 'string' ? 'text/plain' : 'application/octet-stream',
        },
        body: body as string,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

// As a client sends them with an upload
const TYPES: Record<string, string> = {
    txt: 'text/plain',
    pdf: 'application/pdf',
    xhtml: 'application/xhtml+xml',
}

/** A new item with this content, after its jobs. */
async function fileItem(owner: SignedInClient, name: string, body: string | Uint8Array) {
    const row = { id: newId(), name: `${newId()} ${name}`, is_folder: false, owner: owner.id }
    const mime_type = TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? ''
    await insert(owner, ITEMS, { ...row, mime_type, file: await upload(owner, body) })
    await server.jobs.idle()
    return row
}

const textOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, TEXTS)).find(row => row.item === item.id)

const itemNow = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, ITEMS)).find(row => row.id === item.id) as Row

const replace = async (user: SignedInClient, item: { id: string }, body: string | Uint8Array) => {
    const file = await upload(user, body)
    await user.connection.call('drive.replaceFile', { item: item.id, file })
    await server.jobs.idle()
    return file
}

const bytesOf = (value: unknown) => new TextEncoder().encode(String(value)).length

describe('the words of a file', () => {
    test('the words of a docx, a pdf and a text file are in item_texts', async () => {
        const alice = await member()
        const docx = await fileItem(alice, 'a.docx', asset('sample.docx'))
        const pdf = await fileItem(alice, 'a.pdf', asset('funny-jokes.pdf'))
        const plain = await fileItem(alice, 'a.txt', 'a walrus in a hat')

        expect((await textOf(alice, docx))?.body).toContain('Demonstration of DOCX support')
        expect((await textOf(alice, pdf))?.body).toContain('Fruit and Veggie Jokes')
        expect(await textOf(alice, plain)).toMatchObject({
            body: 'a walrus in a hat',
            file: (await itemNow(alice, plain)).file,
        })
    })

    test('the words of an XHTML page have no markup', async () => {
        const alice = await member()
        const page = await fileItem(
            alice,
            'a.xhtml',
            '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p class="lead">a walrus</p></body></html>'
        )
        const body = String((await textOf(alice, page))?.body)
        expect(body).toContain('a walrus')
        expect(body).not.toMatch(/[<>]|class=|xmlns/)
    })

    // Each write of an item moves its version, and a WebDAV MOVE gives up on a row that moved two times (G240). The
    // job of the size writes one time, so the job of the words must write no item that it does not change
    test('the jobs of a new text file write its item one time', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'a.txt', 'a walrus in a hat')
        expect(await textOf(alice, item)).toMatchObject({ body: 'a walrus in a hat' })
        expect((await itemNow(alice, item))._version).toBe(2)
    })

    test('a new file of the item gives new words', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'a.txt', 'first words')
        const file = await replace(alice, item, 'second words')
        expect(await textOf(alice, item)).toMatchObject({ body: 'second words', file })
    })

    test('a long text is cut to 1 MiB, at a full character', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'long.txt', `a${'é'.repeat(0.6 * MEGABYTE)}`)
        const body = String((await textOf(alice, item))?.body)
        expect(bytesOf(body)).toBe(MEGABYTE - 1)
        expect(body.endsWith('é')).toBe(true)
    })

    test('a damaged file gives empty words and does not run again', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'bad.docx', 'this is no zip file')
        expect(await textOf(alice, item)).toMatchObject({
            body: '',
            file: (await itemNow(alice, item)).file,
        })
        expect((await itemNow(alice, item)).preview).toBeFalsy()
        const { jobs } = await server.jobs.list()
        expect(jobs.filter(job => job.name === 'drive.read-file')).toEqual([])
    })

    test('a person who cannot read the item gets no word of it', async () => {
        const alice = await member()
        const stranger = await member()
        const item = await fileItem(alice, 'a.txt', 'the secret word is platypus')

        expect((await rows(stranger, TEXTS)).filter(row => row.item === item.id)).toEqual([])
        // The words are in no row of the list of files
        expect(JSON.stringify(await rows(alice, ITEMS))).not.toContain('platypus')
    })
})

describe('the picture of a document', () => {
    test('a docx, a pptx and a pdf get a picture', async () => {
        const alice = await member()
        for (const name of ['sample.docx', 'sample.pptx', 'funny-jokes.pdf']) {
            const item = await fileItem(alice, name, asset(name))
            const { preview } = await itemNow(alice, item)
            expect(preview, name).toBeTruthy()
            const answer = await alice.fetch(`/api/files/${preview}`)
            expect(answer.headers.get('content-type'), name).toBe('image/png')
            await answer.body?.cancel()
        }
    })

    test('a new file with no picture takes the old picture away', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'a.docx', asset('sample.docx'))
        await replace(alice, item, 'only words now')
        expect((await itemNow(alice, item)).preview).toBeFalsy()
    })

    test('a file above the limit gets no picture and no words', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'huge.txt', 'x'.repeat(5 * MEGABYTE + 1))
        expect(await textOf(alice, item)).toMatchObject({ body: '' })
        expect((await itemNow(alice, item)).preview).toBeFalsy()
        const docx = new Uint8Array(5 * MEGABYTE + 1)
        docx.set(asset('sample.docx'))
        const document = await fileItem(alice, 'huge.docx', docx)
        expect(await textOf(alice, document)).toMatchObject({ body: '' })
        expect((await itemNow(alice, document)).preview).toBeFalsy()
    })

    test('the manager of the server gets no words of the file of another person', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'a.txt', 'mine only')
        expect(await textOf(manager, item)).toBeUndefined()
    })
})
