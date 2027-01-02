import { newId, type Row } from '@ferrobase/client'
import { type Auth, createAuth, memoryStorage } from '@ferrobase/client/auth'
import {
    denied,
    insert,
    remove,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    unseen,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import schema from '../schema'

const ITEMS = 'drive/items'
const SHARES = 'drive/shares'
const ACCESS = 'drive/access'
const STATES = 'drive/item_state'
const VERSIONS = 'drive/versions'
const LINKS = 'drive/share_links'
const TEXTS = 'drive/item_texts'

const refused = (reason: string) => ({ code: 'rejected', reason })

let server: TestServer
let clients: ReturnType<typeof testClients>
let manager: SignedInClient
let admin: Auth['admin']

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    manager = await clients.signIn('owner')
    const auth = createAuth({
        url: server.url,
        storage: memoryStorage(),
        plainStorage: memoryStorage(),
    })
    await auth.signIn('admin@tinycld.org', 'AdminPass1234!')
    await auth.reauth({ password: 'AdminPass1234!' })
    admin = auth.admin
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const member = () => clients.signIn('member')

const itemOf = (owner: { id: string }, values: Row = {}) => ({
    id: newId(),
    name: `File ${newId()}`,
    is_folder: false,
    owner: owner.id,
    ...values,
})
const folderOf = (owner: { id: string }, values: Row = {}) =>
    itemOf(owner, { is_folder: true, ...values })

const make = (user: SignedInClient, values: Row = {}) => insert(user, ITEMS, itemOf(user, values))
const makeFolder = (user: SignedInClient, values: Row = {}) =>
    insert(user, ITEMS, folderOf(user, values))

const shareOf = (item: { id: string }, values: Row) => ({
    id: newId(),
    item: item.id,
    role: 'viewer',
    ...values,
})

const share = (owner: SignedInClient, item: { id: string }, user: { id: string }, role: string) =>
    insert(owner, SHARES, shareOf(item, { user: user.id, role }))

const stored = async (user: SignedInClient, address: string, id: unknown) =>
    (await rows(user, address)).find(row => row.id === id)

const ofItem = async (user: SignedInClient, address: string, item: { id: string }) =>
    (await rows(user, address)).filter(row => row.item === item.id)

async function upload(user: SignedInClient, text: string): Promise<string> {
    const answer = await user.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-file-name': 'a.txt' },
        body: text,
    })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { id: string }).id
}

/** The rows that only server code writes: a version, a share link and the text of an item. */
async function serverRows(owner: SignedInClient, item: { id: string }) {
    const version = await server.records.create(VERSIONS, {
        item: item.id,
        number: 1,
        file: await upload(owner, `one ${newId()}`),
        size: 3,
        source: 'user',
        owner: owner.id,
        created_by: owner.id,
        created_at: Date.now(),
    })
    const link = await server.records.create(LINKS, {
        token: newId().padEnd(64, 'x'),
        role: 'viewer',
        is_active: true,
        item: item.id,
        created_by: owner.id,
        owner: owner.id,
    })
    const text = await server.records.create(TEXTS, { item: item.id, body: 'secret words' })
    return { version, link, text }
}

/** An owner with one shared item in each role. */
async function sharedItem(role: string) {
    const owner = await member()
    const other = await member()
    const item = await make(owner)
    const grant = await share(owner, item, other, role)
    return { owner, other, item, grant, ...(await serverRows(owner, item)) }
}

async function groupWith(...users: { id: string }[]) {
    const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
    const seats: Row[] = []
    for (const user of users) {
        const seat = { id: newId(), group_id: group.id, user: user.id }
        seats.push(await insert(manager, 'group_members', seat))
    }
    return { group, seats }
}

describe('the owner', () => {
    test('the owner makes, reads and changes an item, and does not delete it', async () => {
        const owner = await member()
        const folder = await makeFolder(owner)
        const item = await make(owner, { parent: folder.id })
        expect(await stored(owner, ITEMS, item.id)).toMatchObject({
            ...item,
            size: 0,
            created_by: owner.id,
        })
        await update(owner, ITEMS, item.id, { name: 'Renamed', description: 'A note' })
        expect(await stored(owner, ITEMS, item.id)).toMatchObject({ name: 'Renamed' })
        await expect(remove(owner, ITEMS, item.id)).rejects.toMatchObject(denied)
        expect(await stored(owner, ITEMS, item.id)).toBeDefined()
    })

    test('the file of an item has no limit of the package', () => {
        expect(schema.compiled.collections.items?.fields.file).toMatchObject({ maxBytes: null })
    })

    test('a share has one person or one group, not the owner and not a disabled user', async () => {
        const owner = await member()
        const other = await member()
        const item = await make(owner)
        const { group } = await groupWith()
        const both = shareOf(item, { user: other.id, group_id: group.id })
        await expect(insert(owner, SHARES, both)).rejects.toMatchObject(refused('share_target'))
        await expect(insert(owner, SHARES, shareOf(item, {}))).rejects.toMatchObject(
            refused('share_target')
        )
        await expect(share(owner, item, owner, 'viewer')).rejects.toMatchObject(
            refused('share_with_owner')
        )
        const ofGroup = shareOf(item, { group_id: group.id, role: 'owner' })
        await expect(insert(owner, SHARES, ofGroup)).rejects.toMatchObject({ code: 'invalid_row' })
        const gone = await member()
        gone.connection.close()
        await admin.update(gone.id, { disabled: true })
        await expect(share(owner, item, gone, 'viewer')).rejects.toMatchObject(
            refused('share_disabled_user')
        )
    })

    test('a second share of one person is a conflict', async () => {
        const { owner, other, item } = await sharedItem('viewer')
        await expect(share(owner, item, other, 'editor')).rejects.toMatchObject({
            code: 'conflict',
        })
    })
})

describe('a stranger', () => {
    test('a stranger reads no item, version, share, link or text', async () => {
        const { owner, item } = await sharedItem('viewer')
        const strangers = [
            await member(),
            await clients.signIn('admin'),
            await clients.signIn('owner'),
            await clients.signIn('guest'),
        ]
        for (const stranger of strangers) {
            expect(await stored(stranger, ITEMS, item.id)).toBeUndefined()
            for (const address of [SHARES, ACCESS, VERSIONS, LINKS, TEXTS]) {
                expect(await ofItem(stranger, address, item), address).toEqual([])
            }
        }
        // The owner reads each of them
        for (const address of [SHARES, VERSIONS, LINKS, TEXTS]) {
            expect(await ofItem(owner, address, item), address).toHaveLength(1)
        }
    })

    test('a refusal is the same for an item that exists and one that does not', async () => {
        const { item, grant, version } = await sharedItem('viewer')
        const folder = await serverFolder()
        const stranger = await member()
        const own = await make(stranger)
        const outcomes = (id: string, grantId: string, versionId: string) => [
            () => update(stranger, ITEMS, id, { name: 'Mine' }),
            () => remove(stranger, ITEMS, id),
            () => update(stranger, SHARES, grantId, { role: 'editor' }),
            () => remove(stranger, SHARES, grantId),
            () => insert(stranger, SHARES, shareOf({ id: id }, { user: stranger.id })),
            () => update(stranger, VERSIONS, versionId, { label: 'Mine' }),
            () => remove(stranger, VERSIONS, versionId),
            () => insert(stranger, STATES, stateOf(stranger, { id: id })),
            () => insert(stranger, ITEMS, itemOf(stranger, { parent: id })),
            () => insert(stranger, ITEMS, itemOf(stranger, { attached_to: id })),
            () => update(stranger, ITEMS, own.id, { parent: id }),
        ]
        // A message names the id that the client sent
        const noIds = (text: string) => text.replace(/"[0-9A-Z]{26}"/g, '"<id>"')
        const answersOf = async (writes: (() => Promise<unknown>)[]) => {
            const answers: unknown[] = []
            for (const write of writes) {
                answers.push(
                    await write().then(
                        () => 'saved',
                        ({ code, reason, message }) => ({ code, reason, message: noIds(message) })
                    )
                )
            }
            return answers
        }
        const there = await answersOf(outcomes(item.id, String(grant.id), String(version.id)))
        const absent = await answersOf(outcomes(newId(), newId(), newId()))
        expect(there).toEqual(absent)
        expect(there).not.toContain('saved')
        const inFolder = () => insert(stranger, ITEMS, itemOf(stranger, { parent: folder }))
        await expect(inFolder()).rejects.toMatchObject(refused('no_such_folder'))
    })
})

/** A folder of a new member, made with full authority. */
async function serverFolder() {
    const owner = await member()
    const { id } = await makeFolder(owner)
    return id
}

const stateOf = (user: { id: string }, item: { id: string }) => ({
    id: newId(),
    item: item.id,
    user: user.id,
    is_starred: true,
})

describe('the roles of a share', () => {
    for (const role of ['viewer', 'commentor']) {
        test(`a ${role} reads and does not write`, async () => {
            const { other, item, grant, version } = await sharedItem(role)
            expect(await stored(other, ITEMS, item.id)).toBeDefined()
            expect(await ofItem(other, VERSIONS, item)).toHaveLength(1)
            expect(await ofItem(other, TEXTS, item)).toHaveLength(1)
            // Only the owner reads the link: it has the token
            expect(await ofItem(other, LINKS, item)).toEqual([])
            await expect(update(other, ITEMS, item.id, { name: 'No' })).rejects.toMatchObject(
                denied
            )
            await expect(remove(other, ITEMS, item.id)).rejects.toMatchObject(denied)
            await expect(
                update(other, VERSIONS, version.id, { label: 'No' })
            ).rejects.toMatchObject(denied)
            await expect(remove(other, VERSIONS, version.id)).rejects.toMatchObject(denied)
            await expect(share(other, item, manager, 'viewer')).rejects.toMatchObject(denied)
            await expect(
                update(other, SHARES, String(grant.id), { role: 'editor' })
            ).rejects.toMatchObject(denied)
        })
    }

    test('an editor changes the name and does not delete', async () => {
        const { owner, other, item, version } = await sharedItem('editor')
        await update(other, ITEMS, item.id, { name: 'By the editor' })
        expect(await stored(owner, ITEMS, item.id)).toMatchObject({ name: 'By the editor' })
        await update(other, VERSIONS, version.id, { label: 'Draft' })
        await expect(remove(other, ITEMS, item.id)).rejects.toMatchObject(denied)
        await expect(remove(other, VERSIONS, version.id)).rejects.toMatchObject(denied)
        await expect(share(other, item, manager, 'viewer')).rejects.toMatchObject(denied)
        await remove(owner, VERSIONS, version.id)
    })

    test('the person of a share can leave, and cannot raise the own role', async () => {
        const { other, item, grant } = await sharedItem('viewer')
        expect(await ofItem(other, SHARES, item)).toHaveLength(1)
        await expect(
            update(other, SHARES, String(grant.id), { role: 'editor' })
        ).rejects.toMatchObject(denied)
        await remove(other, SHARES, String(grant.id))
        expect(await stored(other, ITEMS, item.id)).toBeUndefined()
    })

    test('a person has only the own state of an item', async () => {
        const { owner, other, item } = await sharedItem('viewer')
        const state = await insert(other, STATES, stateOf(other, item))
        await update(other, STATES, state.id, { is_starred: false })
        expect(await ofItem(owner, STATES, item)).toEqual([])
        await expect(insert(other, STATES, stateOf(owner, item))).rejects.toMatchObject(denied)
        await expect(update(owner, STATES, state.id, { is_starred: true })).rejects.toMatchObject(
            unseen
        )
        const own = await make(other)
        await expect(update(other, STATES, state.id, { item: own.id })).rejects.toMatchObject(
            refused('field_fixed')
        )
        await remove(other, STATES, state.id)
    })
})

describe('groups, guests and disabled users', () => {
    test('a person of a group reads the item, and loses it at the moment of the removal from the group', async () => {
        const owner = await member()
        const person = await member()
        const item = await make(owner)
        const { group, seats } = await groupWith(person)
        await insert(owner, SHARES, shareOf(item, { group_id: group.id, role: 'editor' }))
        const serverOwned = await serverRows(owner, item)
        expect(await stored(person, ITEMS, item.id)).toBeDefined()
        expect(await ofItem(person, VERSIONS, item)).toHaveLength(1)
        await update(person, ITEMS, item.id, { name: 'By the group' })
        await update(person, VERSIONS, serverOwned.version.id, { label: 'By the group' })

        const live = new Set<unknown>()
        await new Promise<void>((resolve, reject) => {
            person.connection.subscribe(
                ITEMS,
                { where: null },
                {
                    onSnapshot(found) {
                        for (const row of found) live.add(row.id)
                        resolve()
                    },
                    onDelta(changed, deletes) {
                        for (const row of changed) live.add(row.id)
                        for (const id of deletes) live.delete(id)
                    },
                    onInsert: row => live.add(row.id),
                    onUpdate: row => live.add(row.id),
                    onDelete: id => live.delete(id),
                    onError: reject,
                }
            )
        })
        expect(live).toContain(item.id)

        await remove(manager, 'group_members', String(seats[0]?.id))

        await untilPasses(() => expect(live).not.toContain(item.id))
        expect(await stored(person, ITEMS, item.id)).toBeUndefined()
        expect(await ofItem(person, VERSIONS, item)).toEqual([])
    })

    /** The level of a guest in a package is `none` until a row says more. */
    const giveAccess = (user: { id: string }) =>
        insert(manager, 'core/org_pkg_access', {
            id: newId(),
            user: user.id,
            pkg: 'drive',
            access: 'full',
        })

    test('a direct share gives a guest the item', async () => {
        const owner = await member()
        const guest = await clients.signIn('guest')
        const file = await upload(owner, 'for the guest')
        const item = await make(owner, { file })
        await share(owner, item, guest, 'editor')
        expect(await stored(guest, ITEMS, item.id)).toBeDefined()
        expect((await guest.fetch(`/api/files/${file}`)).status).toBe(200)
        const rename = () => update(guest, ITEMS, item.id, { name: 'By the guest' })
        await expect(rename()).rejects.toMatchObject(refused('package_no_access'))
        await giveAccess(guest)
        await rename()
        expect(await stored(guest, ITEMS, item.id)).toMatchObject({ name: 'By the guest' })
    })

    test('a guest makes no item, also with full access to the package', async () => {
        const guest = await clients.signIn('guest')
        await expect(make(guest)).rejects.toMatchObject(refused('package_no_access'))
        await giveAccess(guest)
        await expect(make(guest)).rejects.toMatchObject(denied)
        const owner = await member()
        const folder = await makeFolder(owner)
        await share(owner, folder, guest, 'editor')
        await expect(make(guest, { parent: folder.id })).rejects.toMatchObject(denied)
    })

    test('a disabled user reads nothing', async () => {
        const { other, item } = await sharedItem('editor')
        const file = await upload(other, 'own bytes')
        const own = await make(other, { file })
        expect((await other.fetch(`/api/files/${file}`)).status).toBe(200)

        await admin.update(other.id, { disabled: true })
        await server.hooks.settled()

        expect((await other.fetch('/api/auth/me')).status).toBe(401)
        expect((await other.fetch(`/api/files/${file}`)).status).toBe(401)
        // The server ends the session before a rule runs. `peer.test.ts` proves the disabled case of `roleOn`
        const ended = { code: 'session_ended' }
        await expect(update(other, ITEMS, item.id, { name: 'No' })).rejects.toMatchObject(ended)
        await expect(update(other, ITEMS, own.id, { name: 'No' })).rejects.toMatchObject(ended)
    })
})

describe('the fields of the server', () => {
    test('no client writes a field of the server', async () => {
        const { owner, other, item, grant, version, link, text } = await sharedItem('editor')
        const file = await upload(owner, 'new bytes')
        for (const user of [owner, other]) {
            const held: Row[] = [{ owner: manager.id }, { attached_to: (await make(user)).id }]
            for (const set of held) {
                await expect(update(user, ITEMS, item.id, set)).rejects.toMatchObject(
                    refused('field_fixed')
                )
            }
            const ofServerSets: Row[] = [
                { created_by: manager.id },
                { trashed_root: item.id },
                { preview: await upload(user, `picture ${newId()}`) },
            ]
            for (const set of ofServerSets) {
                await expect(update(user, ITEMS, item.id, set)).rejects.toMatchObject(denied)
            }
        }
        await expect(make(owner, { owner: other.id })).rejects.toMatchObject(denied)
        const ofServerCreates: Row[] = [
            { created_by: other.id },
            { trashed_root: item.id },
            { preview: file },
        ]
        for (const values of ofServerCreates) {
            await expect(make(owner, values)).rejects.toMatchObject(denied)
        }

        const third = await member()
        const byOther = shareOf(await make(owner), { user: other.id, created_by: third.id })
        await expect(insert(owner, SHARES, byOther)).rejects.toMatchObject(denied)
        const { group } = await groupWith()
        const shareSets: Row[] = [
            { item: (await make(owner)).id },
            { user: third.id },
            { group_id: group.id },
        ]
        for (const set of shareSets) {
            await expect(update(owner, SHARES, String(grant.id), set)).rejects.toMatchObject(
                refused('field_fixed')
            )
        }
        await expect(
            update(owner, SHARES, String(grant.id), { created_by: third.id })
        ).rejects.toMatchObject(denied)

        const [row] = await ofItem(owner, ACCESS, item)
        const grantOfThird = {
            id: newId(),
            item: item.id,
            user: third.id,
            role: 'editor',
            can_write: true,
        }
        await expect(insert(owner, ACCESS, grantOfThird)).rejects.toMatchObject(denied)
        const accessSets: Row[] = [
            { item: (await make(owner)).id },
            { share: null },
            { user: third.id },
            { group_id: group.id },
            { role: 'owner' },
            { can_write: false },
        ]
        for (const set of accessSets) {
            await expect(update(owner, ACCESS, String(row?.id), set)).rejects.toMatchObject(denied)
        }
        await expect(remove(owner, ACCESS, String(row?.id))).rejects.toMatchObject(denied)

        const versionSets: Row[] = [
            { item: (await make(owner)).id },
            { number: 9 },
            { file },
            { state: await upload(owner, 'state') },
            { size: 9 },
            { mime_type: 'text/html' },
            { source: 'auto' },
            { owner: other.id },
            { created_by: other.id },
            { editors: [other.id] },
            { created_at: 1 },
        ]
        for (const set of versionSets) {
            await expect(update(owner, VERSIONS, version.id, set)).rejects.toMatchObject(denied)
        }
        const newVersion = {
            id: newId(),
            item: item.id,
            number: 2,
            file,
            size: 1,
            source: 'user',
            owner: owner.id,
            created_at: 1,
        }
        await expect(insert(owner, VERSIONS, newVersion)).rejects.toMatchObject(denied)

        for (const [address, id, set] of [
            [LINKS, link.id, { role: 'editor' }],
            [TEXTS, text.id, { body: 'other' }],
        ] as const) {
            await expect(update(owner, address, id, set)).rejects.toMatchObject(denied)
            await expect(remove(owner, address, id)).rejects.toMatchObject(denied)
        }
        const newLink = {
            id: newId(),
            token: 'x'.repeat(64),
            role: 'viewer',
            is_active: true,
            item: item.id,
            created_by: owner.id,
            owner: owner.id,
            downloads: 0,
            day_downloads: 0,
        }
        await expect(insert(owner, LINKS, newLink)).rejects.toMatchObject(denied)
        const newText = { id: newId(), item: (await make(owner)).id, body: 'x' }
        await expect(insert(owner, TEXTS, newText)).rejects.toMatchObject(denied)
    })
})

describe('the parent and the document of an item', () => {
    const noFolder = refused('no_such_folder')

    test('an item goes only into a folder that the user can write', async () => {
        const owner = await member()
        const other = await member()
        const folder = await makeFolder(owner)
        const file = await make(owner)
        const grant = await share(owner, folder, other, 'viewer')
        const own = await make(other)
        for (const parent of [folder.id, file.id, newId()]) {
            await expect(make(other, { parent })).rejects.toMatchObject(noFolder)
            await expect(update(other, ITEMS, own.id, { parent })).rejects.toMatchObject(noFolder)
        }
        await expect(make(owner, { parent: file.id })).rejects.toMatchObject(noFolder)
        await update(owner, SHARES, String(grant.id), { role: 'editor' })
        await update(other, ITEMS, own.id, { parent: folder.id })
        await make(other, { parent: folder.id })
    })

    test('an editor cannot move a shared file into a folder of a stranger', async () => {
        const { other, item } = await sharedItem('editor')
        const parent = await serverFolder()
        await expect(update(other, ITEMS, item.id, { parent })).rejects.toMatchObject(noFolder)
    })

    // Only a file goes to a file. Server code has no other rule than a client here
    test.each([
        ['a client', (owner: SignedInClient, values: Row) => make(owner, values)],
        [
            'server code',
            (owner: SignedInClient, values: Row) =>
                server.records.create(ITEMS, itemOf(owner, values)),
        ],
    ])('%s cannot attach a folder, or attach to a folder', async (_, create) => {
        const owner = await member()
        const document = await make(owner)
        const folder = await makeFolder(owner)
        const refused: Row[] = [
            { attached_to: document.id, is_folder: true },
            { attached_to: folder.id },
            { attached_to: folder.id, is_folder: true },
        ]
        // The text, as a write of `server.records` gives no reason
        for (const values of refused) {
            await expect(create(owner, values)).rejects.toThrow('A folder cannot be attached')
        }
        await create(owner, { attached_to: document.id })
    })

    // So no later write makes what a create refuses
    test('a client cannot change the document of an item, or make a folder of a file', async () => {
        const owner = await member()
        const document = await make(owner)
        const folder = await makeFolder(owner)
        const image = await make(owner, { attached_to: document.id })
        for (const [item, values] of [
            [image, { attached_to: folder.id }],
            [folder, { attached_to: document.id }],
            [image, { is_folder: true }],
        ] as const) {
            await expect(update(owner, ITEMS, String(item.id), values)).rejects.toMatchObject(
                refused('field_fixed')
            )
        }
    })

    test('an attached image is readable for each reader of the document, and a viewer cannot attach one', async () => {
        const owner = await member()
        const editor = await member()
        const viewer = await member()
        const person = await member()
        const document = await make(owner)
        await share(owner, document, editor, 'editor')
        await share(owner, document, viewer, 'viewer')
        const { group } = await groupWith(person)
        await insert(owner, SHARES, shareOf(document, { group_id: group.id, role: 'editor' }))
        const file = await upload(editor, 'an image')
        const image = await make(editor, { attached_to: document.id, file })
        for (const reader of [owner, editor, viewer, person]) {
            expect(await stored(reader, ITEMS, image.id)).toBeDefined()
            expect((await reader.fetch(`/api/files/${file}`)).status).toBe(200)
        }
        // The rows of the document do not give the right to write the image
        await expect(update(viewer, ITEMS, image.id, { name: 'No' })).rejects.toMatchObject(denied)
        await expect(update(person, ITEMS, image.id, { name: 'No' })).rejects.toMatchObject(denied)
        await expect(remove(owner, ITEMS, image.id)).rejects.toMatchObject(denied)
        for (const parent of [document.id, newId()]) {
            await expect(make(viewer, { attached_to: parent })).rejects.toMatchObject(
                refused('no_such_item')
            )
        }
    })
})

describe('the package level', () => {
    async function limited(access: 'readonly' | 'none') {
        const { owner, other, item, grant, version } = await sharedItem('editor')
        const own = await make(other)
        const ownShare = await share(other, own, owner, 'viewer')
        const state = await insert(other, STATES, stateOf(other, item))
        await insert(manager, 'core/org_pkg_access', {
            id: newId(),
            user: other.id,
            pkg: 'drive',
            access,
        })
        const ownVersion = await serverRows(other, own)
        const writes = [
            () => make(other),
            () => update(other, ITEMS, item.id, { name: 'No' }),
            () => remove(other, ITEMS, own.id),
            () => share(other, own, manager, 'viewer'),
            () => update(other, SHARES, String(ownShare.id), { role: 'editor' }),
            () => remove(other, SHARES, String(ownShare.id)),
            () => remove(other, SHARES, String(grant.id)),
            () => insert(other, STATES, stateOf(other, own)),
            () => update(other, STATES, state.id, { is_starred: false }),
            () => remove(other, STATES, state.id),
            () => update(other, VERSIONS, version.id, { label: 'No' }),
            () => remove(other, VERSIONS, ownVersion.version.id),
        ]
        return { other, item, writes }
    }

    test('read-only access refuses each write', async () => {
        const { other, item, writes } = await limited('readonly')
        for (const write of writes) {
            await expect(write()).rejects.toMatchObject(refused('package_read_only'))
        }
        expect(await stored(other, ITEMS, item.id)).toBeDefined()
    })

    test('no access refuses each write', async () => {
        const { writes } = await limited('none')
        for (const write of writes) {
            await expect(write()).rejects.toMatchObject(refused('package_no_access'))
        }
    })
})
