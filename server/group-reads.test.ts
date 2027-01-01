// A member of a group reads the share and the access row of the group: "Shared with me" and the upload button need them
import { newId, type Row } from '@ferrobase/client'
import { denied, insert, remove, rows, update } from '@tinycld/core/server-test-helpers'
import { expect, test } from 'vitest'
import {
    adminChange,
    clients,
    database,
    folder,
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
    return { owner, person, group, item, grant }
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
    await expect(update(person, SHARES, String(grant.id), { role: 'viewer' })).rejects.toMatchObject(
        denied
    )
    await expect(remove(person, SHARES, String(grant.id))).rejects.toMatchObject(denied)
    await expect(remove(person, ACCESS, String(access?.id))).rejects.toMatchObject(denied)
    expect((await ofItem(owner, SHARES, item)).map(row => row.role)).toEqual(['editor'])
})
