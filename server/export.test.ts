// `POST /api/drive/export`: a PDF or an SVG of a document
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
// As a client sends them with an upload
const TYPES: Record<string, string> = {
    txt: 'text/plain',
    pdf: 'application/pdf',
    png: 'image/png',
}

const asset = (name: string) =>
    new Uint8Array(readFileSync(join(resolve(import.meta.dirname, '../seed-assets'), name)))

let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const member = () => clients.signIn('member')

async function fileItem(owner: SignedInClient, name: string, body: string | Uint8Array) {
    const answer = await owner.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: body as string,
    })
    const { id: file } = (await answer.json()) as { id: string }
    const mime_type = TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? ''
    const row = { id: newId(), name, is_folder: false, owner: owner.id }
    await insert(owner, ITEMS, { ...row, mime_type, file })
    return row
}

async function exportAs(user: SignedInClient, item: { id: string }, to: string) {
    const answer = await user.fetch('/api/drive/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ item: item.id, to }),
    })
    return { status: answer.status, body: (await answer.json()) as Row }
}

const refused = (status: number, code: string) => ({ status, body: { error: { code } } })

describe('an export', () => {
    test('a reader gets a PDF or an SVG, and a stranger gets 404', async () => {
        const alice = await member()
        const reader = await member()
        const stranger = await member()
        const item = await fileItem(alice, 'Letter.docx', asset('sample.docx'))
        const share = { id: newId(), item: item.id, user: reader.id, role: 'viewer' }
        await insert(alice, 'drive/shares', share)

        for (const [to, start] of [
            ['pdf', '%PDF'],
            ['svg', '<?xml'],
        ]) {
            const { status, body } = await exportAs(reader, item, String(to))
            expect(status).toBe(200)
            const answer = await fetch(new URL(String(body.url), server.url))
            expect((await answer.text()).startsWith(String(start))).toBe(true)
            expect(answer.headers.get('content-disposition')).toContain(`Letter.${to}`)
        }
        expect(await exportAs(stranger, item, 'pdf')).toMatchObject(refused(404, 'not_found'))
    })

    test('a person with no access to drive gets no export', async () => {
        const alice = await member()
        const item = await fileItem(alice, 'Mine.txt', 'hello')
        const manager = await clients.signIn('owner')
        const row = { id: newId(), user: alice.id, pkg: 'drive', access: 'none' }
        await insert(manager, 'core/org_pkg_access', row)
        expect(await exportAs(alice, item, 'pdf')).toMatchObject(refused(404, 'not_found'))
    })

    test('a type with no export is refused with unsupported_format', async () => {
        const alice = await member()
        const picture = await fileItem(alice, 'fish.png', asset('fish.png'))
        const pdf = await fileItem(alice, 'jokes.pdf', asset('funny-jokes.pdf'))
        const folder = { id: newId(), name: 'Folder', is_folder: true, owner: alice.id }
        await insert(alice, ITEMS, folder)
        for (const item of [picture, pdf, folder]) {
            expect(await exportAs(alice, item, 'pdf')).toMatchObject(
                refused(422, 'unsupported_format')
            )
        }
        expect((await exportAs(alice, pdf, 'svg')).status).toBe(200)
        expect(await exportAs(alice, pdf, 'png')).toMatchObject(refused(400, 'invalid_request'))
    })

    test('a large file and a damaged file say so', async () => {
        const alice = await member()
        const large = await fileItem(alice, 'large.txt', 'x'.repeat(5 * 1024 * 1024 + 1))
        expect(await exportAs(alice, large, 'pdf')).toEqual({
            status: 422,
            body: { error: { code: 'too_large', message: 'This file is too large to export.' } },
        })
        const damaged = await fileItem(alice, 'bad.docx', 'this is no zip file')
        expect(await exportAs(alice, damaged, 'pdf')).toMatchObject(refused(422, 'export_failed'))
        await server.jobs.idle()
        expect((await rows(alice, ITEMS)).filter(row => row.id === damaged.id)).toHaveLength(1)
    })
})
