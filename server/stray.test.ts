import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId, type Row } from '@ferrobase/client'
import { insert, remove, update } from '@tinycld/core/server-test-helpers'
import { describe, expect, test } from 'vitest'
import {
    adminChange,
    call,
    clients,
    database,
    folder,
    ITEMS,
    make,
    manager,
    member,
    SHARES,
    server,
    share,
    shareServer,
} from '../tests/share-kit'

type User = Awaited<ReturnType<typeof member>>

shareServer()

const strays = async (user: User) => {
    const answer = await call(user, 'drive.strayItems', null as unknown as Row)
    return (answer as unknown as { ids: string[] }).ids
}

/** A folder of `boss` with an editor share for `person`, and a file of `person` in it. */
async function editedFolder(boss: User, person: User) {
    const theirs = await folder(boss, `Boss ${newId()}`)
    const grant = await share(boss, theirs, { user: person.id, role: 'editor' })
    await server.jobs.idle()
    const file = await make(person, `mine ${newId()}.txt`, { parent: theirs.id })
    return { theirs, grant, file }
}

describe('drive.strayItems', () => {
    test('an own file is stray after the share of the editor ended, and only for its owner', async () => {
        const [boss, person] = [await member(), await member()]
        const { grant, file } = await editedFolder(boss, person)
        await make(boss, 'of the boss.txt')
        expect(await strays(person)).toEqual([])

        await remove(boss, SHARES, String(grant.id))
        await server.jobs.idle()

        expect(await strays(person)).toEqual([file.id])
        expect(await strays(boss)).toEqual([])
    })

    test('an own folder there is stray, and an item in that folder is not', async () => {
        const [boss, person] = [await member(), await member()]
        const theirs = await folder(boss, `Boss ${newId()}`)
        const grant = await share(boss, theirs, { user: person.id, role: 'editor' })
        await server.jobs.idle()
        const own = await folder(person, 'Own', { parent: theirs.id })
        await make(person, 'inside.txt', { parent: own.id })

        await remove(boss, SHARES, String(grant.id))
        await server.jobs.idle()

        expect(await strays(person)).toEqual([own.id])
    })

    test('an item in the trash is not in it', async () => {
        const [boss, person] = [await member(), await member()]
        const { grant, file } = await editedFolder(boss, person)
        await update(person, ITEMS, String(file.id), { trashed_at: Date.now() })
        await remove(boss, SHARES, String(grant.id))
        await server.jobs.idle()
        expect(await strays(person)).toEqual([])
    })

    test('a right through a group counts, and not for a guest', async () => {
        const [boss, person] = [await member(), await member()]
        const { theirs, grant, file } = await editedFolder(boss, person)
        const group = await insert(manager, 'user_groups', { id: newId(), name: `Crew ${newId()}` })
        const seat = { id: newId(), group_id: group.id, user: person.id }
        await insert(manager, 'group_members', seat)
        await share(boss, theirs, { group_id: group.id })
        await remove(boss, SHARES, String(grant.id))
        await server.jobs.idle()
        expect(await strays(person)).toEqual([])

        await adminChange(person, { role: 'guest' })
        // Core deletes the membership after the change of the role, not in it
        database(db =>
            db
                .prepare(
                    'INSERT OR IGNORE INTO group_members (id, group_id, user) VALUES (?, ?, ?)'
                )
                .run(newId(), String(group.id), person.id)
        )
        expect(await strays(await clients.signInAgain(person))).toEqual([file.id])
    })

    test('a file in a folder of a third person is stray for the new owner after an offboard', async () => {
        const [leaver, heir, third] = [await member(), await member(), await member()]
        const { file } = await editedFolder(third, leaver)

        const path = `/api/auth/admin/users/${leaver.id}?transferTo=${heir.id}`
        const answer = await manager.fetch(path, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        expect(answer.status, await answer.clone().text()).toBe(200)
        await server.jobs.idle()

        expect(await strays(heir)).toEqual([file.id])
    })

    test('each read of a table uses an index', () => {
        const source = readFileSync(join(import.meta.dirname, 'stray.ts'), 'utf8')
        const [template = ''] = /`WITH parents[^`]*`/.exec(source) ?? []
        const values: (string | number)[] = []
        const sql = template.slice(1, -1).replace(/\$\{(\w+)\}/g, (_, name) => {
            values.push(name === 'most' ? 501 : newId())
            return '?'
        })
        const plan = database(db =>
            db
                .prepare(`EXPLAIN QUERY PLAN ${sql}`)
                .all(...values)
                .map(step => String(step.detail))
        )
        expect(plan.length).toBeGreaterThan(5)
        // `p` and `c` are the two lists of the query itself
        const scans = plan.filter(step => step.startsWith('SCAN') && !/^SCAN [pc]\b/.test(step))
        expect(scans).toEqual([])
    })
})
