// A member of a group reads the share and the access row of the group: "Shared with me" and the upload button need them
import { newId, type Row } from '@ferrobase/client'
import { denied, insert, remove, rows, update } from '@tinycld/core/server-test-helpers'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
    adminChange,
    clients,
    database,
    folder,
    ITEMS,
    manager,
    member,
    SHARES,
    server,
    share,
    shareServer,
} from '../tests/share-kit'

const ACCESS = 'drive/access'

type User = Awaited<ReturnType<typeof member>>

shareServer()

async function groupFolder() {
    const [owner, person] = [await member(), await member()]
    const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
    const seat = { id: newId(), group_id: group.id, user: person.id }
    await insert(manager, 'group_members', seat)
    const item = await folder(owner, `Team ${newId()}`)
    const grant = await share(owner, item, { group_id: group.id, role: 'editor' })
    await server.jobs.idle()
    return { owner, person, group, item, grant, seat }
}

/** A row of the item: the item itself, or a share or a row of access of it. */
const isOf = (item: Row, row: Row) => row.id === item.id || row.item === item.id

/** The rows of an open query, as they are now. */
async function live({ connection }: User, address: string) {
    const found = new Map<unknown, Row>()
    const add = (row: Row) => found.set(row.id, row)
    await new Promise<void>((resolve, reject) => {
        const end = connection.subscribe(
            address,
            { where: null },
            {
                onSnapshot(all) {
                    found.clear()
                    all.forEach(add)
                    resolve()
                },
                onDelta(changed, deletes) {
                    changed.forEach(add)
                    for (const id of deletes) found.delete(id)
                },
                onInsert: add,
                onUpdate: add,
                onDelete: id => found.delete(id),
                onError: reject,
            }
        )
        onTestFinished(() => end())
    })
    return found
}

const ofItem = async (user: User, collection: string, item: Row) =>
    (await rows(user, collection)).filter(row => row.item === item.id)

test('a member of the group reads the share and the access row of the group', async () => {
    const { person, group, item, grant } = await groupFolder()
    expect((await ofItem(person, SHARES, item)).map(row => row.id)).toEqual([grant.id])
    const grants = await ofItem(person, ACCESS, item)
    expect(grants).toMatchObject([{ group_id: group.id, can_write: true, hidden: false }])
})

test('a person outside the group reads neither', async () => {
    const { item } = await groupFolder()
    const outsider = await member()
    expect(await ofItem(outsider, SHARES, item)).toEqual([])
    expect(await ofItem(outsider, ACCESS, item)).toEqual([])
})

test('a guest with an old membership row reads neither', async () => {
    const { person, group, item } = await groupFolder()
    await adminChange(person, { role: 'guest' })
    // Core deletes the membership after the change of the role, not in it
    database(db =>
        db
            .prepare('INSERT OR IGNORE INTO group_members (id, group_id, user) VALUES (?, ?, ?)')
            .run(newId(), String(group.id), person.id)
    )
    const guest = await clients.signInAgain(person)
    expect(await ofItem(guest, SHARES, item)).toEqual([])
    expect(await ofItem(guest, ACCESS, item)).toEqual([])
})

test('a member of the group gets no right to change or remove them', async () => {
    const { owner, person, item, grant } = await groupFolder()
    const [access] = await ofItem(person, ACCESS, item)
    await expect(
        update(person, SHARES, String(grant.id), { role: 'viewer' })
    ).rejects.toMatchObject(denied)
    await expect(remove(person, SHARES, String(grant.id))).rejects.toMatchObject(denied)
    await expect(remove(person, ACCESS, String(access?.id))).rejects.toMatchObject(denied)
    expect((await ofItem(owner, SHARES, item)).map(row => row.role)).toEqual(['editor'])
})

test('a removed member reads no more of them, also in an open query', async () => {
    const { person, item, seat } = await groupFolder()
    const open = [await live(person, SHARES), await live(person, ACCESS), await live(person, ITEMS)]
    const held = () => open.map(found => [...found.values()].some(row => isOf(item, row)))
    expect(held()).toEqual([true, true, true])
    await remove(manager, 'group_members', seat.id)
    await vi.waitFor(() => expect(held()).toEqual([false, false, false]))
    expect(await ofItem(person, SHARES, item)).toEqual([])
    expect(await ofItem(person, ACCESS, item)).toEqual([])
})

test('a hidden row gives a member no read of the item', async () => {
    const { owner, person, item } = await groupFolder()
    await update(owner, ITEMS, String(item.id), { trashed_at: Date.now() })
    await server.jobs.idle()
    expect(await ofItem(person, ACCESS, item)).toMatchObject([{ hidden: true }])
    expect((await rows(person, ITEMS)).map(row => row.id)).not.toContain(item.id)
})
