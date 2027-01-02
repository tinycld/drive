// The shares are seeded with writes of the API as their owner: drive has no screen that shares yet. What the specs test,
// the screens of the person of a share, is driven through the app
import {
    clickSidebarItem,
    expect,
    newUserId,
    ownerOf,
    setPackageAccess,
    signInOnDevice,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, item, openDriveAs, openItem, textFile, uploadButton } from './helpers'
import { folderRow, insert, type Op, write } from './seed'

/** How many groups, each with its member, one write of a fixture makes. */
const GROUPS_IN_WRITE = 25

// So that the test of the readonly person can fail
test('a person with full access has the button New', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await expect(page.getByRole('button', { name: 'New', exact: true })).toBeVisible()
})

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
    // In parts: the audit log writes an entry for each of these rows in a hook of the commit, which has 100 ms for the
    // rows of one write
    for (let at = 0; at < groups.length; at += GROUPS_IN_WRITE) {
        await write(
            asManager,
            ...groups.slice(at, at + GROUPS_IN_WRITE).flatMap((id): Op[] => [
                { op: 'insert', collection: 'user_groups', row: { id, name: `Crew ${id}` } },
                {
                    op: 'insert',
                    collection: 'group_members',
                    row: { id: newUserId(), group_id: id, user: member.id },
                },
            ])
        )
    }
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
