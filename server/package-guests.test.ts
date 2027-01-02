// Which guests hold a share in drive, as core keeps it in `core/package_guests`. Each change of it is in the write that
// ends or gives the share, so the row is read with no wait. Only the rows of the items below a restored folder come
// later, from a job
import { newId } from '@ferrobase/client'
import { remove, type SignedInClient, untilPasses, update } from '@tinycld/core/server-test-helpers'
import { describe, expect, test } from 'vitest'
import {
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

shareServer()

const guest = () => clients.signIn('guest')

const isListed = (user: SignedInClient) =>
    database(
        db =>
            db
                .prepare(
                    "SELECT 1 AS found FROM core_package_guests WHERE user = ? AND pkg = 'drive'"
                )
                .get(user.id) !== undefined
    )

const isStored = (item: { id: string }) =>
    database(
        db =>
            db.prepare('SELECT 1 AS found FROM drive_items WHERE id = ?').get(item.id) !== undefined
    )

const trash = (owner: SignedInClient, item: { id: string }) =>
    update(owner, ITEMS, item.id, { trashed_at: Date.now() })

const restore = (owner: SignedInClient, item: { id: string }) =>
    call(owner, 'drive.restore', { item: item.id })

/** The header of a file client of this user. */
async function basicOf(user: SignedInClient) {
    const made = await user.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Computer', scopes: ['dav'] }),
    })
    const { password } = (await made.json()) as { password: string }
    const email = String((await server.records.get('users', user.id))?.email)
    return `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`
}

const removePerson = async (user: SignedInClient, to?: SignedInClient) => {
    const query = to ? `?transferTo=${to.id}` : ''
    const answer = await manager.fetch(`/api/auth/admin/users/${user.id}${query}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
    expect(answer.status).toBe(200)
    await server.jobs.idle()
}

/** A member with a folder and a file in it, and a guest. */
async function scene() {
    const [owner, other] = await Promise.all([member(), guest()])
    const top = await folder(owner, `top ${newId()}`)
    const file = await make(owner, 'file', { parent: top.id })
    return { owner, other, top, file }
}

describe('a share', () => {
    test('of a file lists the guest, and its end by the owner takes the row away', async () => {
        const { owner, other, file } = await scene()
        expect(isListed(other)).toBe(false)
        const held = await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        await remove(owner, SHARES, String(held.id))
        expect(isListed(other)).toBe(false)
    })

    test('that the guest takes out of the own files takes the row away', async () => {
        const { owner, other, top } = await scene()
        const held = await share(owner, top, { user: other.id })
        expect(isListed(other)).toBe(true)
        await remove(other, SHARES, String(held.id))
        expect(isListed(other)).toBe(false)
    })

    test('keeps the row while the guest holds another one', async () => {
        const { owner, other, top, file } = await scene()
        const first = await share(owner, top, { user: other.id })
        const second = await share(owner, file, { user: other.id })
        await remove(owner, SHARES, String(first.id))
        expect(isListed(other)).toBe(true)
        await remove(owner, SHARES, String(second.id))
        expect(isListed(other)).toBe(false)
    })

    // Only an attached file is deleted for good while a share of it still shows it
    test('ends with the delete of its file', async () => {
        const { owner, other, file } = await scene()
        const image = await make(owner, 'image', { attached_to: file.id })
        await share(owner, image, { user: other.id })
        expect(isListed(other)).toBe(true)
        await call(owner, 'drive.deleteForever', { item: image.id })
        await server.jobs.idle()
        expect(isListed(other)).toBe(false)
    })

    test('stays when its file moves to another folder', async () => {
        const { owner, other, file } = await scene()
        const target = await folder(owner, `target ${newId()}`)
        await share(owner, file, { user: other.id })
        await update(owner, ITEMS, String(file.id), { parent: target.id })
        expect(isListed(other)).toBe(true)
    })

    // The delete of a folder by server code, which takes the files and their shares with it
    test('ends with a delete that takes its item by the cascade', async () => {
        const { owner, other, top, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        await server.records.delete(ITEMS, String(top.id))
        expect(isStored(file)).toBe(false)
        expect(isListed(other)).toBe(false)
    })

    test('ends with a DELETE of WebDAV', async () => {
        const { owner, other, top, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        const path = `/dav/files/${owner.id}/drive/${encodeURIComponent(String(top.name))}/file`
        const authorization = await basicOf(owner)
        const answer = await server.fetch(path, { method: 'DELETE', headers: { authorization } })
        expect(answer.status).toBe(204)
        expect(isListed(other)).toBe(false)
    })

    test('goes before its item in a delete for good, so no cascade takes all shares at once', async () => {
        const { owner, other, top, file } = await scene()
        await share(owner, file, { user: other.id })
        await trash(owner, top)
        database(db =>
            db.exec(`CREATE TRIGGER share_left BEFORE DELETE ON drive_items
                WHEN EXISTS (SELECT 1 FROM drive_shares WHERE item = OLD.id)
                BEGIN SELECT RAISE(ABORT, 'share left'); END`)
        )
        try {
            await call(owner, 'drive.deleteForever', { item: top.id })
            await untilPasses(() => expect(isStored(file)).toBe(false))
        } finally {
            database(db => db.exec('DROP TRIGGER share_left'))
        }
    })
})

describe('the trash', () => {
    test('of the shared file takes the row away, and the restore gives it back', async () => {
        const { owner, other, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        await trash(owner, file)
        expect(isListed(other)).toBe(false)
        await restore(owner, file)
        expect(isListed(other)).toBe(true)
    })

    test('of a folder takes the row of a share on a file in it away, and the restore gives it back', async () => {
        const { owner, other, top, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        await trash(owner, top)
        expect(isListed(other)).toBe(false)
        await restore(owner, top)
        // The restore shows the rows of the items below in a job
        await untilPasses(() => expect(isListed(other)).toBe(true))
    })

    test('of one file in a shared folder keeps the row', async () => {
        const { owner, other, top, file } = await scene()
        await share(owner, top, { user: other.id })
        await trash(owner, file)
        expect(isListed(other)).toBe(true)
    })

    test('by `drive.moveTree` takes the rows away', async () => {
        const { owner, other, top, file } = await scene()
        const second = await guest()
        await share(owner, file, { user: other.id })
        await share(owner, top, { user: second.id })
        expect([isListed(other), isListed(second)]).toEqual([true, true])
        await call(owner, 'drive.moveTree', { items: [top.id], write: 'trash' })
        expect(isListed(other)).toBe(false)
        expect(isListed(second)).toBe(false)
    })

    test('by `drive.moveTree` of a file with nothing below it takes the row away', async () => {
        const { owner, other, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        await call(owner, 'drive.moveTree', { items: [file.id], write: 'trash' })
        expect(isListed(other)).toBe(false)
    })

    // The job of a restore has not reached the file, so the move out of the folder is what shows its rows
    test.each([
        'a write',
        'drive.moveTree',
    ])('of a restored folder keeps a file hidden until its job, or until %s moves it out', async way => {
        const { owner, other, top, file } = await scene()
        const target = await folder(owner, `target ${newId()}`)
        await share(owner, file, { user: other.id })
        await trash(owner, top)
        await server.jobs.idle()
        database(db =>
            db.exec(`CREATE TRIGGER held BEFORE UPDATE OF trashed_at ON drive_items
                    WHEN OLD.id = '${file.id}' AND NEW.parent IS OLD.parent
                    BEGIN SELECT RAISE(ABORT, 'held'); END`)
        )
        try {
            await restore(owner, top)
            expect(isListed(other)).toBe(false)
            if (way === 'a write') {
                await update(owner, ITEMS, String(file.id), { parent: target.id })
            } else {
                const args = { items: [file.id], write: 'move', parent: target.id }
                await call(owner, 'drive.moveTree', args)
            }
            expect(isListed(other)).toBe(true)
        } finally {
            database(db => db.exec('DROP TRIGGER held'))
        }
    })
})

describe('a person who is removed', () => {
    // The files stay with the removed person, and so do their shares
    test('with no new owner: the shares of their files stay', async () => {
        const { owner, other, file } = await scene()
        await share(owner, file, { user: other.id })
        await removePerson(owner)
        expect(isStored(file)).toBe(true)
        expect(isListed(other)).toBe(true)
    })

    test('with a new owner: the shares of their files stay', async () => {
        const { owner, other, file } = await scene()
        await share(owner, file, { user: other.id })
        await removePerson(owner, await member())
        expect(isListed(other)).toBe(true)
    })

    // Core also takes the row away, in a job after the write. The trigger stops that job
    test('who is the guest: no row stays', async () => {
        const { owner, other, file } = await scene()
        await share(owner, file, { user: other.id })
        expect(isListed(other)).toBe(true)
        database(db =>
            db.exec(`CREATE TRIGGER no_core_job BEFORE INSERT ON _jobs
                WHEN NEW.name LIKE '%package-guests-check'
                BEGIN SELECT RAISE(ABORT, 'held'); END`)
        )
        try {
            await removePerson(other)
            // The user record stays, so no cascade takes the row of core
            expect(await server.records.get('users', other.id)).not.toBeNull()
            expect(isListed(other)).toBe(false)
        } finally {
            database(db => db.exec('DROP TRIGGER no_core_job'))
        }
    })
})
