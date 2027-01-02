// `is_template` of `drive/items`: the server gives it from the name
import { newId, type Row } from '@ferrobase/client'
import { insert, rows, update } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import {
    call,
    folder,
    ITEMS,
    member,
    server,
    shareServer,
    textFile,
    upload,
} from '../tests/share-kit'

type User = Awaited<ReturnType<typeof member>>
type Item = Row & { id: string }

shareServer()

const ofServer = { message: expect.stringContaining('cannot be written by this user') }

const itemOf = async (user: User, id: unknown) =>
    (await rows(user, ITEMS)).find(row => row.id === id)
const template = () => `${newId()}.tmpl.docx`
const plain = () => `${newId()}.docx`
const file = async (user: User, name: string) => (await textFile(user, name)) as Item
const rename = (user: User, item: Item, name: string) => update(user, ITEMS, item.id, { name })

test('a new file with the name of a template is a template', async () => {
    const owner = await member()
    const one = await file(owner, template())
    const upper = await file(owner, `${newId()}.TMPL.XLSX`)
    const other = await file(owner, plain())
    const dir = (await folder(owner, template())) as Item
    for (const [item, is_template] of [
        [one, true],
        [upper, true],
        [other, false],
        [dir, false],
    ] as const) {
        expect(await itemOf(owner, item.id)).toMatchObject({ is_template })
    }
})

test('a rename makes a template and ends one', async () => {
    const owner = await member()
    const item = await file(owner, plain())
    await rename(owner, item, template())
    expect(await itemOf(owner, item.id)).toMatchObject({ is_template: true })
    await rename(owner, item, plain())
    expect(await itemOf(owner, item.id)).toMatchObject({ is_template: false })
})

test('a copy and a new content keep it from the name', async () => {
    const owner = await member()
    const source = await file(owner, plain())
    const { item } = await call(owner, 'drive.copyItem', {
        item: source.id,
        name: template(),
        parent: null,
    })
    expect(await itemOf(owner, item)).toMatchObject({ is_template: true })

    const replaced = await file(owner, template())
    await call(owner, 'drive.replaceFile', {
        item: replaced.id,
        file: await upload(owner, 'more'),
    })
    expect(await itemOf(owner, replaced.id)).toMatchObject({ is_template: true })
})

test('a client cannot set it', async () => {
    const owner = await member()
    const row = { name: plain(), owner: owner.id, is_folder: false, is_template: true }
    await expect(insert(owner, ITEMS, row)).rejects.toMatchObject(ofServer)
    const item = await file(owner, plain())
    await expect(update(owner, ITEMS, item.id, { is_template: true })).rejects.toMatchObject(
        ofServer
    )
    expect(await itemOf(owner, item.id)).toMatchObject({ is_template: false })
    await server.jobs.idle()
})
