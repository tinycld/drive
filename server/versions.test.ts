// The versions of a file, through the functions that a client calls, and the retention job
import { newId, type Row } from '@ferrobase/client'
import {
    denied,
    insert,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { LABEL_CHARS } from '../shared/limits'
import { planRetention } from '../shared/retention'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const VERSIONS = 'drive/versions'
const DAY = 24 * 60 * 60 * 1000

const refused = (reason: string) => ({ code: 'rejected', reason })
const noItem = refused('no_such_item')

let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient
let setQuota: (bytes: number) => Promise<void>

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    manager = await clients.signIn('owner')
    const row = { id: newId(), app: 'core', name: 'storage_limit_bytes' }
    await insert(manager, 'core/settings', { ...row, value: 0 })
    setQuota = async bytes => {
        await update(manager, 'core/settings', row.id, { value: bytes })
    }
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const member = () => clients.signIn('member')

async function upload(user: SignedInClient, text: string): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
        body: text,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

async function content(user: SignedInClient, file: unknown): Promise<string> {
    const answer = await user.fetch(`/api/files/${file}`)
    expect(answer.status).toBe(200)
    return answer.text()
}

const itemOf = (owner: { id: string }, values: Row = {}): Row & { id: string } => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})

async function fileItem(owner: SignedInClient, text = 'one') {
    const file = await upload(owner, text)
    return insert(owner, ITEMS, itemOf(owner, { file, size: text.length }))
}

const share = (owner: SignedInClient, item: { id: string }, user: { id: string }, role: string) =>
    insert(owner, SHARES, { id: newId(), item: item.id, user: user.id, role })

const itemRow = async (user: SignedInClient, item: { id: string }) => {
    const found = (await rows(user, ITEMS)).find(row => row.id === item.id)
    if (!found) throw new Error('no item')
    return found
}

const versionsOf = async (user: SignedInClient, item: { id: string }) =>
    (await rows(user, VERSIONS))
        .filter(row => row.item === item.id)
        .sort((a, b) => Number(a.number) - Number(b.number))

const contents = async (user: SignedInClient, item: { id: string }) =>
    Promise.all((await versionsOf(user, item)).map(version => content(user, version.file)))

const call = (user: SignedInClient, name: string, args: Row) =>
    user.connection.call(name, args) as Promise<Row>

const replace = async (user: SignedInClient, item: { id: string }, text: string) =>
    call(user, 'drive.replaceFile', { item: item.id, file: await upload(user, text) })
const snapshot = (user: SignedInClient, item: { id: string }, label = '') =>
    call(user, 'drive.snapshot', { item: item.id, label })
const restore = (user: SignedInClient, item: { id: string }, version: unknown) =>
    call(user, 'drive.restoreVersion', { item: item.id, version: String(version) })
const currentFile = (user: SignedInClient, item: { id: string }) =>
    call(user, 'drive.currentFile', { item: item.id })

test('each overwrite keeps the old content first', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await replace(owner, item, 'two!')
    await replace(owner, item, 'three')

    const now = await itemRow(owner, item)
    expect(await content(owner, now.file)).toBe('three')
    expect(now).toMatchObject({ size: 5, mime_type: 'text/plain' })
    expect(await contents(owner, item)).toEqual(['one', 'two!'])
    expect(await versionsOf(owner, item)).toMatchObject([
        { number: 1, size: 3, source: 'upload', owner: owner.id, created_by: owner.id },
        { number: 2, size: 4, source: 'upload' },
    ])
    expect(await currentFile(owner, item)).toEqual({ file: now.file })
})

test('a second try after a lost answer makes no second version', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    const file = await upload(owner, 'two')
    await call(owner, 'drive.replaceFile', { item: item.id, file })
    await call(owner, 'drive.replaceFile', { item: item.id, file })
    expect(await contents(owner, item)).toEqual(['one'])
})

test('the first content of an item with no file makes no version', async () => {
    const owner = await member()
    const item = await insert(owner, ITEMS, itemOf(owner))
    await replace(owner, item, 'one')
    expect(await content(owner, (await itemRow(owner, item)).file)).toBe('one')
    expect(await versionsOf(owner, item)).toEqual([])
})

test('a restore keeps the content of now, and names where the new one came from', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item, 'First')
    await replace(owner, item, 'two')
    const [first] = await versionsOf(owner, item)

    await restore(owner, item, first?.id)

    expect(await content(owner, (await itemRow(owner, item)).file)).toBe('one')
    expect(await contents(owner, item)).toEqual(['one', 'one', 'two', 'one'])
    expect((await versionsOf(owner, item)).slice(2)).toMatchObject([
        { source: 'user', label: 'Before the restore of First' },
        { source: 'user', label: 'Restored from First' },
    ])
    const [, second] = await versionsOf(owner, item)
    await restore(owner, item, second?.id)
    expect((await versionsOf(owner, item)).at(-1)).toMatchObject({
        label: 'Restored from Version 2',
    })
})

/** An upload as the command line makes it: it claims no type, and text has no type by its bytes. */
async function untyped(user: SignedInClient, body: string | Uint8Array<ArrayBuffer>) {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'a' },
        body,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

async function untypedMarkdown(owner: SignedInClient) {
    const file = await untyped(owner, '# one')
    return insert(owner, ITEMS, itemOf(owner, { name: `Notes ${newId()}.md`, file, size: 5 }))
}

const replaceWith = (user: SignedInClient, item: { id: string }, file: string) =>
    call(user, 'drive.replaceFile', { item: item.id, file })

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

test('a replacement with no type gets the type of the name of the item', async () => {
    const owner = await member()
    const item = await untypedMarkdown(owner)

    await replaceWith(owner, item, await untyped(owner, '# two'))

    expect(await itemRow(owner, item)).toMatchObject({ mime_type: 'text/markdown' })
})

test('a restore of a version with no type gets the type of the name of the item', async () => {
    const owner = await member()
    const item = await untypedMarkdown(owner)
    await snapshot(owner, item, 'First')
    await replaceWith(owner, item, await untyped(owner, PNG))
    const [first] = await versionsOf(owner, item)

    await restore(owner, item, first?.id)

    expect(await itemRow(owner, item)).toMatchObject({ mime_type: 'text/markdown' })
})

test('the versions of an upload with no type have the type of the name of the item', async () => {
    const owner = await member()
    const item = await untypedMarkdown(owner)

    await snapshot(owner, item, 'First')
    await replaceWith(owner, item, await untyped(owner, '# two'))
    const [first] = await versionsOf(owner, item)
    await restore(owner, item, first?.id)

    const types = (await versionsOf(owner, item)).map(version => version.mime_type)
    expect(types.length).toBeGreaterThan(1)
    expect(new Set(types)).toEqual(new Set(['text/markdown']))
})

test('a known type of the new file wins over the name of the item', async () => {
    const owner = await member()
    const item = await untypedMarkdown(owner)

    await replaceWith(owner, item, await untyped(owner, PNG))
    expect(await itemRow(owner, item)).toMatchObject({ mime_type: 'image/png' })

    await snapshot(owner, item, 'Picture')
    await replaceWith(owner, item, await untyped(owner, '# two'))
    const picture = (await versionsOf(owner, item)).find(version => version.label === 'Picture')
    await restore(owner, item, picture?.id)

    expect(await itemRow(owner, item)).toMatchObject({ mime_type: 'image/png' })
})

/** The versions that the daily job would remove so many days from now. */
async function goneAfter(owner: SignedInClient, item: { id: string }, days: number) {
    const found = (await versionsOf(owner, item)).map(row => ({
        id: String(row.id),
        source: row.source as 'upload' | 'user' | 'auto',
        label: (row.label as string | null) || null,
        createdAt: Number(row.created_at),
    }))
    return planRetention(found, (await server.clock.advance(0)) + days * DAY)
}

test('the content that a restore replaces stays after the daily job', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item, 'First')
    const [first] = await versionsOf(owner, item)
    await replace(owner, item, 'two')
    await restore(owner, item, first?.id)
    await replace(owner, item, 'three')
    await restore(owner, item, first?.id)

    expect(await goneAfter(owner, item, 8)).toEqual([])
    expect(await goneAfter(owner, item, 100)).toEqual([])
    expect((await versionsOf(owner, item)).map(row => row.label)).toContain(
        'Before the restore of First'
    )
})

test('a restore gives a label to the automatic version that holds the content of now', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item)
    const [first] = await versionsOf(owner, item)
    await replace(owner, item, 'two')
    const now = await itemRow(owner, item)
    await server.records.create(VERSIONS, {
        item: item.id,
        number: 3,
        file: await upload(owner, 'two'),
        size: 3,
        source: 'auto',
        owner: owner.id,
        created_at: await server.clock.advance(0),
        editors: [],
        source_file: now.file,
    })

    await restore(owner, item, first?.id)

    const after = await versionsOf(owner, item)
    expect(after.map(row => row.number)).toEqual([1, 2, 3, 4])
    expect(after[2]).toMatchObject({ source: 'auto', label: 'Before the restore of Version 1' })
})

test('a long label of a version is cut in the name of the content before a restore', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item, 'x'.repeat(LABEL_CHARS))
    const [first] = await versionsOf(owner, item)
    await replace(owner, item, 'two')

    await restore(owner, item, first?.id)

    const label = (await versionsOf(owner, item)).at(-2)?.label as string
    expect([...label]).toHaveLength(LABEL_CHARS)
    expect(label).toMatch(/^Before the restore of x/)
})

test('a restore takes only a version of this item', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    const other = await fileItem(owner, 'other')
    await snapshot(owner, other)
    const [version] = await versionsOf(owner, other)
    await expect(restore(owner, item, version?.id)).rejects.toMatchObject(
        refused('no_such_version')
    )
})

test('two overwrites at the same time keep both contents', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await Promise.all([replace(owner, item, 'left'), replace(owner, item, 'right')])

    const now = await content(owner, (await itemRow(owner, item)).file)
    const all = [...(await contents(owner, item)), now]
    expect(all.sort()).toEqual(['left', 'one', 'right'])
})

describe('who can', () => {
    test('a viewer cannot replace, restore or keep a version, and an editor can', async () => {
        const owner = await member()
        const viewer = await member()
        const editor = await member()
        const item = await fileItem(owner, 'one')
        await share(owner, item, viewer, 'viewer')
        await share(owner, item, editor, 'editor')
        await snapshot(editor, item, 'By the editor')
        const [version] = await versionsOf(owner, item)

        await expect(replace(viewer, item, 'x')).rejects.toMatchObject(noItem)
        await expect(snapshot(viewer, item)).rejects.toMatchObject(noItem)
        await expect(restore(viewer, item, version?.id)).rejects.toMatchObject(noItem)
        await expect(
            update(viewer, VERSIONS, String(version?.id), { label: 'x' })
        ).rejects.toMatchObject(denied)
        // A viewer reads the file
        expect(await currentFile(viewer, item)).toEqual({ file: item.file })

        await replace(editor, item, 'two')
        await restore(editor, item, version?.id)
        expect(await content(owner, (await itemRow(owner, item)).file)).toBe('one')
        // The owner of the item pays for each version
        const kept = await versionsOf(owner, item)
        expect(kept.map(row => row.owner)).toEqual(kept.map(() => owner.id))
        expect(kept.at(-1)).toMatchObject({ created_by: editor.id })
    })

    test('a stranger gets the answer of an item that does not exist', async () => {
        const owner = await member()
        const stranger = await member()
        const item = await fileItem(owner, 'one')
        await snapshot(owner, item)
        const [version] = await versionsOf(owner, item)
        for (const target of [item, { id: newId() }]) {
            await expect(replace(stranger, target, 'x')).rejects.toMatchObject(noItem)
            await expect(snapshot(stranger, target)).rejects.toMatchObject(noItem)
            await expect(restore(stranger, target, version?.id)).rejects.toMatchObject(noItem)
            await expect(currentFile(stranger, target)).rejects.toMatchObject(noItem)
        }
    })

    test('a person who lost a file in the trash gives it no new version', async () => {
        const owner = await member()
        const editor = await member()
        const item = await fileItem(owner, 'one')
        await share(owner, item, editor, 'editor')
        for (const grant of await rows(owner, 'drive/access')) {
            if (grant.item !== item.id) continue
            await server.records.update('drive/access', String(grant.id), { hidden: true })
        }
        await expect(replace(editor, item, 'x')).rejects.toMatchObject(noItem)
        await expect(snapshot(editor, item)).rejects.toMatchObject(noItem)
        await expect(currentFile(editor, item)).rejects.toMatchObject(noItem)
    })

    test('a person takes no file of another person', async () => {
        const owner = await member()
        const thief = await member()
        const item = await fileItem(thief, 'mine')
        const unused = await upload(owner, 'secret')
        const inUse = (await fileItem(owner, 'used')).file

        // A file of another person looks as an id of no file
        for (const file of [unused, String(inUse), newId()]) {
            await expect(
                call(thief, 'drive.replaceFile', { item: item.id, file })
            ).rejects.toMatchObject({ code: 'invalid_row' })
        }
        expect((await itemRow(thief, item)).file).toBe(item.file)
        // Nothing of the refused calls stays
        expect(await versionsOf(thief, item)).toEqual([])
    })

    test('a person with read-only access to the package keeps no version', async () => {
        const owner = await member()
        const item = await fileItem(owner, 'one')
        await snapshot(owner, item)
        const [version] = await versionsOf(owner, item)
        await insert(manager, 'core/org_pkg_access', {
            id: newId(),
            user: owner.id,
            pkg: 'drive',
            access: 'readonly',
        })
        const readOnly = refused('package_read_only')
        await expect(snapshot(owner, item)).rejects.toMatchObject(readOnly)
        await expect(replace(owner, item, 'x')).rejects.toMatchObject(readOnly)
        await expect(restore(owner, item, version?.id)).rejects.toMatchObject(readOnly)
        expect(await currentFile(owner, item)).toEqual({ file: item.file })
    })
})

const fixed = refused('field_fixed')

test('a client gives a file only in the create, and no later write changes it', async () => {
    const owner = await member()
    const editor = await member()
    const item = await fileItem(owner, 'one')
    const empty = await insert(owner, ITEMS, itemOf(owner))
    await share(owner, item, editor, 'editor')

    for (const user of [owner, editor]) {
        const writes: Row[] = [
            { file: await upload(user, 'two') },
            { file: null },
            { size: 99 },
            { mime_type: 'text/html' },
        ]
        for (const values of writes) {
            await expect(update(user, ITEMS, item.id, values)).rejects.toMatchObject(fixed)
        }
    }
    await expect(
        update(owner, ITEMS, empty.id, { file: await upload(owner, 'late') })
    ).rejects.toMatchObject(fixed)
    // A write that sends the value that the row has changes nothing
    await update(owner, ITEMS, item.id, { name: 'Renamed', file: item.file, size: 3 })

    expect(await content(owner, (await itemRow(owner, item)).file)).toBe('one')
    expect((await itemRow(owner, empty)).file).toBeFalsy()
    expect(await versionsOf(owner, item)).toEqual([])
})

test('one batch cannot create an item and then give it another file', async () => {
    const owner = await member()
    const first = await upload(owner, 'one')
    const second = await upload(owner, 'two')
    const creates: Row[] = [{ file: first, size: 3 }, {}]
    for (const values of creates) {
        const row = itemOf(owner, values)
        await expect(
            owner.connection.write([
                { op: 'insert', collection: ITEMS, row },
                { op: 'update', collection: ITEMS, id: row.id, set: { file: second } },
            ])
        ).rejects.toMatchObject(fixed)
        expect((await rows(owner, ITEMS)).map(found => found.id)).not.toContain(row.id)
    }
})

test('a restore of an item whose content the newest version has makes no auto version', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item, 'First')
    const [first] = await versionsOf(owner, item)

    await restore(owner, item, first?.id)

    expect(await versionsOf(owner, item)).toMatchObject([
        { source: 'user', label: 'First' },
        { source: 'user', label: 'Restored from First' },
    ])
})

test('a snapshot of an item with no file is refused with no_file', async () => {
    const owner = await member()
    const item = await insert(owner, ITEMS, itemOf(owner))
    await expect(snapshot(owner, item)).rejects.toMatchObject(refused('no_file'))
    await expect(currentFile(owner, item)).rejects.toMatchObject(refused('no_file'))
})

test('a client gives a label, and an empty label is none', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item, '  ')
    const [version] = await versionsOf(owner, item)
    expect(version).toMatchObject({ source: 'user', label: null })
    const label = async () => (await versionsOf(owner, item))[0]?.label
    await update(owner, VERSIONS, String(version?.id), { label: ' Draft ' })
    expect(await label()).toBe('Draft')
    await update(owner, VERSIONS, String(version?.id), { label: '' })
    expect(await label()).toBeNull()
})

test('with no room, a version of a person is refused with a message and nothing changes', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    await snapshot(owner, item)
    const [version] = await versionsOf(owner, item)
    await setQuota(4)
    try {
        const full = {
            code: 'rejected',
            reason: 'storage_full',
            message: expect.stringContaining('storage limit exceeded'),
        }
        await expect(snapshot(owner, item)).rejects.toMatchObject(full)
        await expect(replace(owner, item, 'two')).rejects.toMatchObject(full)
        await expect(restore(owner, item, version?.id)).rejects.toMatchObject(full)
    } finally {
        await setQuota(0)
    }
    expect((await itemRow(owner, item)).file).toBe(item.file)
    expect(await versionsOf(owner, item)).toHaveLength(1)
})

test('the job removes old automatic versions, and the editors stay', async () => {
    const owner = await member()
    const item = await fileItem(owner, 'one')
    const now = await server.clock.advance(0)
    // Noon of a day about 30 days ago, so that the hours before it are of the same day
    const noon = Math.floor((now - 30 * DAY) / DAY) * DAY + DAY / 2
    const old = async (number: number, createdAt: number, values: Row = {}) =>
        server.records.create(VERSIONS, {
            item: item.id,
            number,
            file: await upload(owner, `v${number} ${newId()}`),
            size: 3,
            source: 'auto',
            owner: owner.id,
            created_at: createdAt,
            editors: [{ name: `editor ${number}` }],
            ...values,
        })
    await old(1, noon - 3000)
    await old(2, noon - 2000, { label: 'Named' })
    await old(3, noon - 1000)
    await old(4, noon)
    // More than one transaction of removals
    for (let number = 5; number < 215; number += 1) await old(number, noon - 10_000 - number)

    await server.cron.run('drive', 'drive.retention')
    await server.jobs.idle()

    const kept = await versionsOf(owner, item)
    expect(kept.map(row => row.number)).toEqual([2, 4])
    const names = (row: Row | undefined) => (row?.editors as { name: string }[]).map(e => e.name)
    expect(names(kept[1])).toContain('editor 3')
    expect(names(kept[0])).toContain('editor 1')
    expect(names(kept[0])).toContain('editor 214')
    expect(names(kept[0])).toHaveLength(212)
})
