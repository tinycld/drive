// `drive.copyItem`: a copy of a file, which is a new item of the caller
import { newId, type Row } from '@ferrobase/client'
import { insert, rows, update } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import {
    call,
    database,
    folder,
    ITEMS,
    manager,
    member,
    packageLevel,
    refused,
    SHARES,
    server,
    share,
    shareServer,
    textFile,
} from '../tests/share-kit'

type User = Awaited<ReturnType<typeof member>>

shareServer()

const copy = (user: User, item: Row, name: string, parent: Row | null = null) =>
    call(user, 'drive.copyItem', {
        item: String(item.id),
        name,
        parent: parent === null ? null : String(parent.id),
    })

const itemOf = async (user: User, id: unknown) =>
    (await rows(user, ITEMS)).find(row => row.id === id)

const contentOf = async (user: User, file: unknown) =>
    (await user.fetch(`/api/files/${String(file)}`)).text()

const name = () => `${newId()}.txt`

test('a copy has the content, the caller as its owner and no share', async () => {
    const [owner, person] = [await member(), await member()]
    const source = (await textFile(owner, name())) as Row & { id: string }
    await share(owner, source, { user: person.id })
    await server.jobs.idle()

    const { item } = await copy(person, source, String(source.name))
    const made = await itemOf(person, item)
    expect(made).toMatchObject({
        name: source.name,
        owner: person.id,
        parent: null,
        size: source.size,
        mime_type: 'text/plain',
    })
    expect(made?.file).not.toBe(source.file)
    expect(await contentOf(person, made?.file)).toBe(source.name)
    expect((await rows(person, SHARES)).filter(row => row.item === item)).toEqual([])
    expect(await itemOf(owner, item)).toBeUndefined()
})

test('a copy with a name that is a path gets a name that is none', async () => {
    const owner = await member()
    const source = await textFile(owner, name())
    const first = await copy(owner, source, 'a/b.txt')
    const second = await copy(owner, source, '..')
    expect([first.name, second.name]).toEqual(['a_b.txt', '_'])
})

test('a copy beside its source gets a free name', async () => {
    const owner = await member()
    const top = await folder(owner, `Box ${newId()}`)
    const source = await textFile(owner, 'note.txt', { parent: top.id })
    const answer = await copy(owner, source, 'note.txt', top)
    const made = await itemOf(owner, answer.item)
    expect(made).toMatchObject({ name: 'note (1).txt', parent: top.id })
    // What a client needs to open the copy at once
    expect(answer).toEqual({
        item: made?.id,
        name: 'note (1).txt',
        mimeType: 'text/plain',
        size: made?.size,
        file: made?.file,
    })
})

test('a file that the caller cannot read answers as one that does not exist', async () => {
    const [owner, outsider] = [await member(), await member()]
    const source = await textFile(owner, name())
    await expect(copy(outsider, source, 'mine.txt')).rejects.toMatchObject(refused('no_such_item'))
    await expect(copy(outsider, { id: newId() }, 'mine.txt')).rejects.toMatchObject(
        refused('no_such_item')
    )
})

test('a file in the trash is a source for its owner only, and the copy is not in the trash', async () => {
    const [owner, person] = [await member(), await member()]
    const source = (await textFile(owner, name())) as Row & { id: string }
    await share(owner, source, { user: person.id })
    await update(owner, ITEMS, source.id, { trashed_at: Date.now() })
    await server.jobs.idle()

    await expect(copy(person, source, 'mine.txt')).rejects.toMatchObject(refused('no_such_item'))
    const { item } = await copy(owner, source, 'again.txt')
    expect((await itemOf(owner, item))?.trashed_at).toBeNull()
})

test('a copy of an attached file is a file of the caller, attached to nothing', async () => {
    const [owner, person] = [await member(), await member()]
    const document = (await textFile(owner, name())) as Row & { id: string }
    const image = await textFile(owner, name(), { attached_to: document.id })
    await share(owner, document, { user: person.id })
    await server.jobs.idle()

    const { item } = await copy(person, image, 'picture.txt')
    expect(await itemOf(person, item)).toMatchObject({ owner: person.id, attached_to: null })
})

test('a folder has no copy', async () => {
    const owner = await member()
    const top = await folder(owner, `Box ${newId()}`)
    await expect(copy(owner, top, 'again')).rejects.toMatchObject(refused('not_a_file'))
})

test('a folder that the caller cannot write takes no copy', async () => {
    const [owner, person] = [await member(), await member()]
    const source = await textFile(owner, name())
    const top = await folder(owner, `Box ${newId()}`)
    await share(owner, source, { user: person.id })
    await share(owner, top, { user: person.id })
    await server.jobs.idle()
    await expect(copy(person, source, 'mine.txt', top)).rejects.toMatchObject(
        refused('no_such_folder')
    )
})

test('a person with the level readonly makes no copy', async () => {
    const [owner, person] = [await member(), await member()]
    const source = await textFile(owner, name())
    await share(owner, source, { user: person.id })
    await server.jobs.idle()
    await packageLevel(person, 'readonly')
    await expect(copy(person, source, 'mine.txt')).rejects.toMatchObject({ code: 'rejected' })
})

test('a file over the limit of a copy is refused with a clear text', async () => {
    const owner = await member()
    const source: Row = await textFile(owner, name())
    // No test uploads 1 GiB, so the size of the stored file is set
    database(db =>
        db
            .prepare('UPDATE _files SET size = ? WHERE id = ?')
            .run(1024 ** 3 + 1, String(source.file))
    )
    await expect(copy(owner, source, 'big.txt')).rejects.toMatchObject({
        ...refused('file_too_large'),
        message: expect.stringContaining('larger than 1 GB'),
    })
})

test('with no room for the caller, no copy is made', async () => {
    const owner = await member()
    const source = await textFile(owner, name())
    const limit = { id: newId(), app: 'core', name: 'storage_limit_bytes', value: 1 }
    await insert(manager, 'core/settings', limit)
    const before = (await rows(owner, ITEMS)).length
    await expect(copy(owner, source, 'again.txt')).rejects.toMatchObject(refused('storage_full'))
    expect(await rows(owner, ITEMS)).toHaveLength(before)
})
