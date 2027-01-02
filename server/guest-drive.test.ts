// A guest for whom no admin set a level of drive: the share is the grant. Each write that a share permits, with no
// share, a viewer share and an editor share of a folder of a member
import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    update,
} from '@tinycld/core/server-test-helpers'
import { beforeAll, describe, expect, test } from 'vitest'
import {
    call,
    clients,
    database,
    folder,
    ITEMS,
    make,
    manager,
    member,
    packageLevel,
    refused,
    SHARES,
    server,
    share,
    shareServer,
    textFile,
    upload,
} from '../tests/share-kit'

shareServer()

const noAccess = refused('package_no_access')
const NOTHING = { code: expect.stringMatching(/^(rejected|not_found|rule_denied)$/) }

const guest = () => clients.signIn('guest')

const QUOTA = { id: newId(), app: 'core', name: 'storage_limit_bytes' }
let hasQuota = false
/** The storage limit for each person. 0: none. */
async function setStorage(value: number) {
    if (hasQuota) await update(manager, 'core/settings', QUOTA.id, { value })
    else await insert(manager, 'core/settings', { ...QUOTA, value })
    hasQuota = true
}

const itemRow = async (user: SignedInClient, id: string) =>
    (await rows(user, ITEMS)).find(row => row.id === id)

const stored = (id: string) =>
    database(
        db =>
            db
                .prepare(
                    'SELECT name, parent, owner, created_by, trashed_at FROM drive_items WHERE id = ?'
                )
                .get(id) as Row | undefined
    )

/** What the row of an item has for a new item of a guest: the client sends the own id as the owner. */
const newItem = (user: SignedInClient, values: Row) => ({
    id: newId(),
    name: `New ${newId()}`,
    is_folder: false,
    owner: user.id,
    ...values,
})

/** `Team/Plan.txt` and `Team/Sub` of a member, and a guest with the given share of `Team`. */
async function shared(role: 'viewer' | 'editor' | null) {
    const alice = await member()
    const person = await guest()
    const team = await folder(alice, 'Team')
    const file = await textFile(alice, 'Plan.txt', { parent: team.id })
    const sub = await folder(alice, 'Sub', { parent: team.id })
    const other = await folder(alice, 'Other')
    const grant = role ? await share(alice, team, { user: person.id, role }) : null
    await server.jobs.idle()
    return { alice, person, team, file, sub, other, grant }
}

type Shared = Awaited<ReturnType<typeof shared>>

/** The writes of the collections that a client does, each on its own folder and file. */
const WRITES: Record<string, (s: Shared) => Promise<unknown>> = {
    'create a file': s => insert(s.person, ITEMS, newItem(s.person, { parent: s.team.id })),
    'create a folder': s =>
        insert(s.person, ITEMS, newItem(s.person, { parent: s.team.id, is_folder: true })),
    'attach a file': s => insert(s.person, ITEMS, newItem(s.person, { attached_to: s.file.id })),
    rename: s => update(s.person, ITEMS, s.file.id, { name: 'Renamed.txt' }),
    'move within the share': s => update(s.person, ITEMS, s.file.id, { parent: s.sub.id }),
    trash: s => update(s.person, ITEMS, s.file.id, { trashed_at: Date.now() }),
    'move by drive.moveTree': s =>
        call(s.person, 'drive.moveTree', { items: [s.file.id], write: 'move', parent: s.sub.id }),
    'trash by drive.moveTree': s =>
        call(s.person, 'drive.moveTree', { items: [s.file.id], write: 'trash' }),
    'drive.countShared': s =>
        call(s.person, 'drive.countShared', { item: s.file.id, write: 'trash' }),
    'drive.snapshot': s => call(s.person, 'drive.snapshot', { item: s.file.id }),
    'drive.replaceFile': async s =>
        call(s.person, 'drive.replaceFile', {
            item: s.file.id,
            file: await upload(s.person, 'new words'),
        }),
}

describe.each(['no share', 'viewer'] as const)('a guest with %s writes nothing', share_ => {
    test.each(Object.keys(WRITES))('%s', async name => {
        const s = await shared(share_ === 'viewer' ? 'viewer' : null)
        const before = database(db => db.prepare('SELECT count(*) AS n FROM drive_items').get())
        const row = stored(s.file.id)
        await expect(WRITES[name]?.(s)).rejects.toMatchObject(NOTHING)
        expect(stored(s.file.id)).toEqual(row)
        expect(database(db => db.prepare('SELECT count(*) AS n FROM drive_items').get())).toEqual(
            before
        )
    })
})

describe('a guest with an editor share', () => {
    test.each(Object.keys(WRITES))('%s', async name => {
        const s = await shared('editor')
        await WRITES[name]?.(s)
    })

    test.each([
        ['into the root', { parent: null }],
        ['into a folder that is not shared', 'other'],
    ] as const)('does not move a file %s', async (_case, to) => {
        const s = await shared('editor')
        const parent = to === 'other' ? s.other.id : null
        await expect(update(s.person, ITEMS, s.file.id, { parent })).rejects.toMatchObject(NOTHING)
        await expect(
            call(s.person, 'drive.moveTree', { items: [s.file.id], write: 'move', parent })
        ).rejects.toMatchObject(NOTHING)
        expect(stored(s.file.id)?.parent).toBe(s.team.id)
    })

    test('creates nothing in the root, and nothing in a folder that is not shared', async () => {
        const s = await shared('editor')
        const places: Row[] = [{}, { parent: s.other.id }, { is_folder: true }]
        for (const values of places) {
            const made = insert(s.person, ITEMS, newItem(s.person, values))
            await expect(made).rejects.toMatchObject(NOTHING)
        }
        const other = insert(
            s.person,
            ITEMS,
            newItem(s.person, { parent: s.team.id, owner: s.alice.id })
        )
        await expect(other).rejects.toMatchObject(NOTHING)
    })

    test('makes items of the owner of the top folder, and keeps the role on them', async () => {
        const s = await shared('editor')
        const inSub = newItem(s.person, { parent: s.sub.id, name: 'Mine.txt' })
        const attached = newItem(s.person, { attached_to: s.file.id })
        for (const row of [inSub, attached]) {
            await insert(s.person, ITEMS, row)
            expect(stored(row.id)).toMatchObject({ owner: s.alice.id, created_by: s.person.id })
        }
        await update(s.person, ITEMS, inSub.id, { name: 'Still mine.txt' })
        await update(s.person, ITEMS, inSub.id, { parent: s.team.id })
        await update(s.person, ITEMS, inSub.id, { trashed_at: Date.now() })
        // The trash of the owner: only the owner of the tree has it then
        expect(await itemRow(s.alice, inSub.id)).toMatchObject({ name: 'Still mine.txt' })
        expect(await itemRow(s.person, inSub.id)).toBeUndefined()
        const back = update(s.person, ITEMS, inSub.id, { trashed_at: null })
        await expect(back).rejects.toMatchObject(NOTHING)
        await expect(call(s.person, 'drive.restore', { item: inSub.id })).rejects.toMatchObject(
            noAccess
        )
    })

    test('loses the items that they made when the share ends', async () => {
        const s = await shared('editor')
        const row = newItem(s.person, { parent: s.team.id })
        await insert(s.person, ITEMS, row)
        await remove(s.alice, SHARES, String(s.grant?.id))
        await server.jobs.idle()
        expect(await itemRow(s.person, row.id)).toBeUndefined()
    })

    test('gets the refusal of a full storage, as the owner', async () => {
        const s = await shared('editor')
        await setStorage(1)
        try {
            const file = await upload(s.person, 'more than the limit')
            const row = newItem(s.person, { parent: s.team.id, file, size: 19 })
            const made = insert(s.person, ITEMS, row)
            await expect(made).rejects.toMatchObject(refused('storage_full'))
        } finally {
            await setStorage(0)
        }
    })

    test('shares nothing, makes no link, and deletes nothing for good', async () => {
        const s = await shared('editor')
        const third = await member()
        const calls: [string, Row][] = [
            ['drive.makeLink', { item: s.file.id, role: 'viewer' }],
            ['drive.invite', { item: s.file.id, emails: ['a@example.test'], role: 'viewer' }],
            ['drive.deleteForever', { item: s.file.id }],
            ['drive.restore', { item: s.file.id }],
        ]
        for (const [name, args] of calls) {
            await expect(call(s.person, name, args), name).rejects.toMatchObject(noAccess)
        }
        await expect(share(s.person, s.file, { user: third.id })).rejects.toMatchObject(NOTHING)
        await expect(
            update(s.person, SHARES, String(s.grant?.id), { role: 'viewer' })
        ).rejects.toMatchObject(NOTHING)
    })

    test('has no role through a group', async () => {
        const s = await shared(null)
        const group = await insert(manager, 'user_groups', { id: newId(), name: `G ${newId()}` })
        // No screen puts a guest in a group, and a person who is a guest now can still have the row
        database(db => {
            const seat = 'INSERT INTO group_members (id, group_id, user) VALUES (?, ?, ?)'
            db.prepare(seat).run(newId(), group.id, s.person.id)
        })
        await share(s.alice, s.team, { group_id: group.id, role: 'editor' })
        await server.jobs.idle()
        const made = insert(s.person, ITEMS, newItem(s.person, { parent: s.team.id }))
        await expect(made).rejects.toMatchObject(NOTHING)
    })
})

describe('what a guest has of their own beside a share', () => {
    test.each([
        'viewer',
        'editor',
    ] as const)('%s: a star, and the end of the own share', async role => {
        const s = await shared(role)
        const state = { id: newId(), item: s.file.id, user: s.person.id, is_starred: true }
        await insert(s.person, 'drive/item_state', state)
        await update(s.person, 'drive/item_state', state.id, { is_starred: false })
        await remove(s.person, 'drive/item_state', state.id)
        await remove(s.person, SHARES, String(s.grant?.id))
        expect(await itemRow(s.person, s.file.id)).toBeUndefined()
    })

    test('no star of an item that is not shared, and not the share of another', async () => {
        const s = await shared(null)
        const state = { id: newId(), item: s.file.id, user: s.person.id, is_starred: true }
        await expect(insert(s.person, 'drive/item_state', state)).rejects.toMatchObject(NOTHING)
        const third = await member()
        const grant = await share(s.alice, s.team, { user: third.id })
        const gone = remove(s.person, SHARES, String(grant.id))
        await expect(gone).rejects.toMatchObject(NOTHING)
    })

    test('a label of a version, as an editor and not as a viewer', async () => {
        for (const role of ['viewer', 'editor'] as const) {
            const s = await shared(role)
            await call(s.alice, 'drive.snapshot', { item: s.file.id })
            const [version] = (await rows(s.alice, 'drive/versions')).filter(
                row => row.item === s.file.id
            )
            const label = update(s.person, 'drive/versions', String(version?.id), { label: 'x' })
            if (role === 'editor') await label
            else await expect(label).rejects.toMatchObject(NOTHING)
            const restored = call(s.person, 'drive.restoreVersion', {
                item: s.file.id,
                version: version?.id,
            })
            if (role === 'editor') await restored
            else await expect(restored).rejects.toMatchObject(NOTHING)
        }
    })
})

describe('a guest with a row of a level', () => {
    test('with full, makes an own item in the root, as a member', async () => {
        const person = await guest()
        await packageLevel(person, 'full')
        const row = await make(person, 'Own.txt')
        expect(stored(row.id)).toMatchObject({ owner: person.id })
    })

    test('with readonly, writes nothing with an editor share', async () => {
        const s = await shared('editor')
        await packageLevel(s.person, 'readonly')
        const write = update(s.person, ITEMS, s.file.id, { name: 'x.txt' })
        await expect(write).rejects.toMatchObject(refused('package_read_only'))
    })
})

// No screen gives a guest an item. The person who is a guest now made it as a member, and nobody shared it with them
test('a guest writes nothing on an item that they own and nobody shared', async () => {
    const s = await shared(null)
    database(db =>
        db.prepare('UPDATE drive_items SET owner = ? WHERE id = ?').run(s.person.id, s.file.id)
    )
    const writes = [
        () => update(s.person, ITEMS, s.file.id, { name: 'x.txt' }),
        () => call(s.person, 'drive.moveTree', { items: [s.file.id], write: 'trash' }),
        () => call(s.person, 'drive.snapshot', { item: s.file.id }),
        () => insert(s.person, ITEMS, newItem(s.person, { attached_to: s.file.id })),
    ]
    for (const write of writes) await expect(write()).rejects.toMatchObject(NOTHING)
    const own = await itemRow(s.person, s.file.id)
    expect((await s.person.fetch(`/api/files/${own?.file}`)).status).toBe(200)
})

// A person who was a member and is a guest now owns items from that time. No screen changes a role here
const giveTo = (user: { id: string }, item: string) =>
    database(db => db.prepare('UPDATE drive_items SET owner = ? WHERE id = ?').run(user.id, item))

const giveTree = (user: { id: string }, item: string, from: { id: string }) => {
    giveTo(user, item)
    database(db =>
        db
            .prepare('UPDATE drive_access SET user = ? WHERE user = ? AND share IS NULL')
            .run(user.id, from.id)
    )
}

const starOf = (user: SignedInClient, item: string) => ({
    id: newId(),
    item,
    user: user.id,
    is_starred: true,
})

test('a guest who owns a tree writes no item of another person in it', async () => {
    const bob = await member()
    const carol = await member()
    const person = await guest()
    const top = await folder(bob, 'Top')
    await share(bob, top, { user: carol.id, role: 'editor' })
    await server.jobs.idle()
    const sub = await folder(carol, 'Sub', { parent: top.id })
    const file = await textFile(carol, 'Hers.txt', { parent: sub.id })
    await server.jobs.idle()
    giveTree(person, top.id, bob)
    const made = newItem(person, { parent: sub.id })
    const writes = [
        () => update(person, ITEMS, file.id, { name: 'Mine.txt' }),
        () => insert(person, ITEMS, made),
        () => call(person, 'drive.moveTree', { items: [file.id], write: 'trash' }),
        () => call(person, 'drive.snapshot', { item: file.id }),
        () => call(person, 'drive.countShared', { item: file.id, write: 'trash' }),
        () => insert(person, 'drive/item_state', starOf(person, file.id)),
    ]
    for (const write of writes) await expect(write()).rejects.toMatchObject(NOTHING)
    const client = await computer(person)
    for (const [method, path] of [
        ['PUT', 'Top/Sub/Hers.txt'],
        ['MKCOL', 'Top/Sub/New'],
        ['DELETE', 'Top/Sub/Hers.txt'],
    ] as const) {
        expect([403, 404, 409], method).toContain(await client(method, path, { body: 'x' }))
    }
    expect(stored(file.id)).toMatchObject({ name: 'Hers.txt', trashed_at: null })
    expect(stored(made.id)).toBeUndefined()
})

test('a guest moves an own item only to a folder with an editor share', async () => {
    const s = await shared('editor')
    const own = await folder(s.alice, 'Own')
    await server.jobs.idle()
    giveTree(s.person, own.id, s.alice)
    giveTo(s.person, s.file.id)
    for (const parent of [null, own.id]) {
        const writes = [
            () => update(s.person, ITEMS, s.file.id, { parent }),
            () => call(s.person, 'drive.moveTree', { items: [s.file.id], write: 'move', parent }),
        ]
        for (const write of writes) await expect(write()).rejects.toMatchObject(NOTHING)
    }
    const client = await computer(s.person)
    for (const to of ['Plan.txt', 'Own/Plan.txt']) {
        const status = await client('MOVE', 'Team/Plan.txt', { to })
        expect([403, 404, 409], to).toContain(status)
    }
    expect(stored(s.file.id)?.parent).toBe(s.team.id)
    await update(s.person, ITEMS, s.file.id, { parent: s.sub.id })
    await call(s.person, 'drive.moveTree', {
        items: [s.file.id],
        write: 'move',
        parent: s.team.id,
    })
    expect(await client('MOVE', 'Team/Plan.txt', { to: 'Team/Sub/Plan.txt' })).toBe(201)
    expect(stored(s.file.id)?.parent).toBe(s.sub.id)
})

const usedBy = (user: { id: string }) =>
    Number(
        database(db =>
            db
                .prepare('SELECT bytes AS n FROM core_storage_usage WHERE entry = ?')
                .get(`drive:${user.id}`)
        )?.n ?? 0
    )

// A copy that the server did not roll back: its maker lost the share, or is disabled
test('the job of each night deletes a copy that a guest left, and frees the storage', async () => {
    const s = await shared('editor')
    const probe = await make(s.alice, 'Probe.txt')
    const now = Number((await server.records.get(ITEMS, probe.id))?.created_at)
    const old = { trashed_at: 1, created_at: now - 24 * 60 * 60_000 - 60_000 }
    const before = usedBy(s.alice)
    const ofGuest = { ...old, owner: s.alice.id, created_by: s.person.id }
    const copy = newItem(s.person, { ...ofGuest, parent: s.team.id, is_folder: true })
    await server.records.create(ITEMS, copy)
    const file = await upload(s.alice, 'copied')
    const child = newItem(s.person, { ...ofGuest, parent: copy.id, file, size: 6 })
    await server.records.create(ITEMS, child)
    expect(usedBy(s.alice)).toBe(before + 6)
    await remove(s.alice, SHARES, String(s.grant?.id))

    await server.cron.run('drive', 'drive.sweep-copies')
    await server.jobs.idle()

    expect([stored(copy.id), stored(child.id)]).toEqual([undefined, undefined])
    expect(usedBy(s.alice)).toBe(before)
})

// The limit is for each person, and the owner of the tree pays for what a guest adds. So a guest has the answer that the
// owner has
describe('a full storage', () => {
    const noRoom = refused('storage_full')

    async function full() {
        const s = await shared('editor')
        await setStorage(usedBy(s.alice))
        return s
    }

    test('refuses the item of an upload, which counts for nobody before', async () => {
        const s = await full()
        try {
            const file = await upload(s.person, 'more')
            expect([usedBy(s.person), usedBy(s.alice)]).toEqual([0, usedBy(s.alice)])
            const row = newItem(s.person, { parent: s.team.id, file, size: 4 })
            await expect(insert(s.person, ITEMS, row)).rejects.toMatchObject(noRoom)
        } finally {
            await setStorage(0)
        }
    })

    test('refuses a new version', async () => {
        const s = await full()
        try {
            const file = await upload(s.person, 'many more new words than the file has')
            const replaced = call(s.person, 'drive.replaceFile', { item: s.file.id, file })
            await expect(replaced).rejects.toMatchObject(noRoom)
        } finally {
            await setStorage(0)
        }
    })

    test.each(['guest', 'member'] as const)('answers 507 to a file client of a %s', async who => {
        const s = await shared('editor')
        const owner = await computer(s.alice)
        await owner('MKCOL', 'Team/Two')
        await owner('PUT', 'Team/Two/a.txt', { body: 'aaaa' })
        await owner('PUT', 'Team/Two/b.txt', { body: 'bbbb' })
        await server.jobs.idle()
        const client = who === 'guest' ? await computer(s.person) : owner
        await setStorage(usedBy(s.alice))
        try {
            expect(await client('PUT', 'Team/New.txt', { body: 'x' })).toBe(507)
            expect(await client('PUT', 'Team/Plan.txt', { body: 'changed' })).toBe(507)
            expect(await client('COPY', 'Team/Two', { to: 'Team/Two copy' })).toBe(507)
        } finally {
            await setStorage(0)
        }
    })
})

// A file client of a guest, which signs in with an app password
async function computer(user: SignedInClient) {
    const made = await user.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Computer', scopes: ['dav'] }),
    })
    const { password } = (await made.json()) as { password: string }
    const email = String((await server.records.get('users', user.id))?.email)
    const authorization = `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`
    const url = (path: string) =>
        `/dav/files/${user.id}/drive/${path.split('/').map(encodeURIComponent).join('/')}`
    return async (method: string, path: string, { body = '', to = '' } = {}) => {
        const answer = await server.fetch(url(path), {
            method,
            headers: {
                authorization,
                'content-type': 'text/plain',
                ...(to && { destination: url(to) }),
            },
            ...(method === 'PUT' && { body }),
        })
        return answer.status
    }
}

/** PUT of a new file, PUT over a file, MKCOL, COPY, MOVE and DELETE in the shared folder `Team`. */
const DAV: [string, string, { body?: string; to?: string }][] = [
    ['PUT', 'Team/Plan.txt', { body: 'changed' }],
    ['PUT', 'Team/New.txt', { body: 'new' }],
    ['MKCOL', 'Team/New folder', {}],
    ['COPY', 'Team/Plan.txt', { to: 'Team/Copy.txt' }],
    ['MOVE', 'Team/Plan.txt', { to: 'Team/Moved.txt' }],
    ['DELETE', 'Team/Moved.txt', {}],
]

describe('a file client of a guest', () => {
    let dav: Awaited<ReturnType<typeof computer>>
    let s: Shared

    beforeAll(async () => {
        s = await shared('editor')
        dav = await computer(s.person)
    })

    test('writes in a folder with an editor share', async () => {
        const answers: string[] = []
        for (const [method, path, more] of DAV) {
            answers.push(`${method} ${path} ${await dav(method, path, more)}`)
        }
        await server.jobs.idle()
        expect(answers).toEqual([
            'PUT Team/Plan.txt 204',
            'PUT Team/New.txt 201',
            'MKCOL Team/New folder 201',
            'COPY Team/Plan.txt 201',
            'MOVE Team/Plan.txt 201',
            'DELETE Team/Moved.txt 204',
        ])
        const made = database(db =>
            db
                .prepare(
                    `SELECT name, owner, created_by FROM drive_items
                    WHERE parent = ? AND name IN ('New.txt', 'Copy.txt', 'New folder') ORDER BY name`
                )
                .all(s.team.id)
        )
        const ofAlice = { owner: s.alice.id, created_by: s.person.id }
        expect(made).toEqual(
            ['Copy.txt', 'New folder', 'New.txt'].map(name => ({ name, ...ofAlice }))
        )
    })

    test('copies a folder with what it holds', async () => {
        const folderOf = await shared('editor')
        const client = await computer(folderOf.person)
        await client('PUT', 'Team/Sub/a.txt', { body: 'a' })
        expect(await client('COPY', 'Team/Sub', { to: 'Team/Sub copy' })).toBe(201)
        await server.jobs.idle()
        const copied = database(db =>
            db
                .prepare(
                    `SELECT i.name, i.owner, i.trashed_at FROM drive_items AS i
                    JOIN drive_items AS p ON p.id = i.parent WHERE p.name = 'Sub copy' AND p.parent = ?`
                )
                .all(folderOf.team.id)
        )
        expect(copied).toEqual([{ name: 'a.txt', owner: folderOf.alice.id, trashed_at: null }])
    })

    test('writes nothing in the root', async () => {
        expect([403, 404, 409]).toContain(await dav('PUT', 'Own.txt', { body: 'x' }))
        expect([403, 404, 409]).toContain(await dav('MKCOL', 'Own'))
    })

    // The rollback of a copy deletes as the guest, and the items of the copy have the owner of the tree
    test('leaves nothing of a COPY that finds no room', async () => {
        const folderOf = await shared('editor')
        const client = await computer(folderOf.person)
        // A second file in a folder below, so that the COPY takes it in a second step
        await client('PUT', 'Team/Sub/a.txt', { body: 'a'.repeat(1000) })
        await client('MKCOL', 'Team/Sub/Inner')
        await client('PUT', 'Team/Sub/Inner/b.txt', { body: 'b'.repeat(1000) })
        await server.jobs.idle()
        const used = database(db =>
            db
                .prepare('SELECT bytes AS n FROM core_storage_usage WHERE entry = ?')
                .get(`drive:${folderOf.alice.id}`)
        )
        // The limit is for each person, and the owner of the tree pays. Room for one byte, so the first file of the copy
        // lands: a new row has one byte until its size is read
        await setStorage(Number(used?.n) + 1)
        try {
            expect(await client('COPY', 'Team/Sub', { to: 'Team/Sub copy' })).toBe(507)
            const left = () =>
                database(db =>
                    db
                        .prepare(`SELECT name FROM drive_items WHERE parent = ? ORDER BY name`)
                        .all(folderOf.team.id)
                ).map(row => row.name)
            await expect.poll(left).toEqual(['Plan.txt', 'Sub'])
            await server.jobs.idle()
        } finally {
            await setStorage(0)
        }
    })

    test('writes nothing with a viewer share', async () => {
        const viewer = await shared('viewer')
        const client = await computer(viewer.person)
        const before = stored(viewer.file.id)
        for (const [method, path, more] of DAV) {
            expect([403, 404, 409], `${method} ${path}`).toContain(await client(method, path, more))
        }
        expect(stored(viewer.file.id)).toEqual(before)
    })
})
