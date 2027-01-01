// The shares are seeded with writes of the API as their owner: drive has no screen that shares yet. What the specs test,
// the screens of the person of a share, is driven through the app
import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    loginAs,
    navigateToPackage,
    newUserId,
    ownerOf,
    setPackageAccess,
    signInOnDevice,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openItem, textFile, uploadButton } from './helpers'

type Device = Awaited<ReturnType<typeof signInOnDevice>>

type Op =
    | { op: 'insert'; collection: string; row: Record<string, unknown> }
    | { op: 'delete'; collection: string; id: string }

async function write(as: Device, ...ops: Op[]) {
    const response = await as.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({ ops }),
    })
    if (!response.ok) throw new Error(`the rows were not written: ${await response.text()}`)
}

async function insert(as: Device, collection: string, values: Record<string, unknown>) {
    const id = newUserId()
    await write(as, { op: 'insert', collection, row: { id, ...values } })
    return id
}

const folderRow = (name: string, owner: string, parent: string | null = null) => ({
    name,
    owner,
    parent,
    is_folder: true,
})

async function openDriveAs(page: Page, { email, password }: { email: string; password: string }) {
    await loginAs(page, email, password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
}

test('a readonly person sees no upload button', async ({ page, newMember, server }) => {
    const member = await newMember()
    await setPackageAccess(server, member.id, 'drive', 'readonly')
    await openDriveAs(page, member)
    await expect(page.getByTestId('drive-view-list')).toBeVisible()
    await expect(uploadButton(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0)
})

test('a viewer of a folder sees no upload button, and an editor through a group sees it', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const asManager = await ownerOf(server)
    const looks = await insert(asBoss, 'drive/items', folderRow('Looks', boss.id))
    const works = await insert(asBoss, 'drive/items', folderRow('Works', boss.id))
    const group = await insert(asManager, 'user_groups', { name: `Crew ${newUserId()}` })
    await insert(asManager, 'group_members', { group_id: group, user: member.id })
    await insert(asBoss, 'drive/shares', { item: looks, user: member.id, role: 'viewer' })
    await insert(asBoss, 'drive/shares', { item: works, group_id: group, role: 'editor' })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Looks')
    await expect(page.getByText('No files in this location')).toBeVisible()
    await expect(page.getByTestId('drive-rights-known').filter({ visible: true })).toBeVisible()
    await expect(uploadButton(page)).toHaveCount(0)

    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Works')
    await chooseFiles(page, [textFile('by-the-group.txt')])
    await expect(item(page, 'by-the-group.txt')).toBeVisible()
})

test('My Files shows an own file whose folder I cannot read', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Lent', boss.id))
    const share = await insert(asBoss, 'drive/shares', {
        item: folder,
        user: member.id,
        role: 'editor',
    })
    const asMember = await signInOnDevice(server, member)
    await insert(asMember, 'drive/items', {
        name: 'kept.txt',
        owner: member.id,
        parent: folder,
        is_folder: false,
    })
    await write(asBoss, { op: 'delete', collection: 'drive/shares', id: share })

    await openDriveAs(page, member)
    await expect(item(page, 'kept.txt')).toBeVisible()
    await expect(item(page, 'Lent')).toHaveCount(0)
})

test('a person of 300 groups sees the files that are shared with one of them', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const asManager = await ownerOf(server)
    const groups = Array.from({ length: 300 }, () => newUserId()).sort()
    await write(
        asManager,
        ...groups.flatMap((id): Op[] => [
            { op: 'insert', collection: 'user_groups', row: { id, name: `Crew ${id}` } },
            {
                op: 'insert',
                collection: 'group_members',
                row: { id: newUserId(), group_id: id, user: member.id },
            },
        ])
    )
    // The first and the last group are in different queries of the screen
    for (const [name, group] of [
        ['of the first', groups[0]],
        ['of the last', groups[299]],
    ]) {
        const folder = await insert(asBoss, 'drive/items', folderRow(String(name), boss.id))
        await insert(asBoss, 'drive/shares', { item: folder, group_id: group, role: 'viewer' })
    }

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await expect(item(page, 'of the first')).toBeVisible()
    await expect(item(page, 'of the last')).toBeVisible()
})
