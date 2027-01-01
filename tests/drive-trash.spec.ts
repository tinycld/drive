// The trash: a move to it, a restore and a delete for good. The folders are seeded (`seed.ts`)
import { clickSidebarItem, expect, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { chooseAction, chooseFolder, item, openDriveAs, openItem } from './helpers'
import { folderRow, insert } from './seed'

test('a person moves an item to the trash and restores it', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Draft', member.id))

    await openDriveAs(page, member)
    await chooseAction(page, 'Draft', 'Move to trash')
    await expect(item(page, 'Draft')).toHaveCount(0)
    await clickSidebarItem(page, 'Trash')
    await chooseAction(page, 'Draft', 'Restore')
    await expect(item(page, 'Draft')).toHaveCount(0)
    await clickSidebarItem(page, 'My Files')
    await expect(item(page, 'Draft')).toBeVisible()
})

test('an item whose folder is in the trash goes into another folder', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    const outer = await insert(own, 'drive/items', folderRow('Outer', member.id))
    await insert(own, 'drive/items', folderRow('Inner', member.id, outer))
    await insert(own, 'drive/items', folderRow('Safe', member.id))

    await openDriveAs(page, member)
    await openItem(page, 'Outer')
    await chooseAction(page, 'Inner', 'Move to trash')
    await expect(item(page, 'Inner')).toHaveCount(0)
    await clickSidebarItem(page, 'My Files')
    await chooseAction(page, 'Outer', 'Move to trash')

    await clickSidebarItem(page, 'Trash')
    await chooseAction(page, 'Inner', 'Restore to...')
    await chooseFolder(page, 'Safe', 'Restore here')
    await expect(item(page, 'Inner')).toHaveCount(0)
    await clickSidebarItem(page, 'My Files')
    await openItem(page, 'Safe')
    await expect(item(page, 'Inner')).toBeVisible()
})

test('a delete for good says how much it takes', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    const box = await insert(own, 'drive/items', folderRow('Box', member.id))
    for (const name of ['a', 'b']) {
        await insert(own, 'drive/items', folderRow(name, member.id, box))
    }

    await openDriveAs(page, member)
    await chooseAction(page, 'Box', 'Move to trash')
    await clickSidebarItem(page, 'Trash')
    await chooseAction(page, 'Box', 'Delete permanently')
    await expect(page.getByText('“Box” and the 2 items in it')).toBeVisible()
    await page.getByRole('button', { name: 'Delete permanently' }).click()
    await expect(item(page, 'Box')).toHaveCount(0)
    await expect(page.getByText('Trash is empty')).toBeVisible()
})

test('the owner of a folder takes back the trash of a file of another person', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const box = await insert(asBoss, 'drive/items', folderRow('Team box', boss.id))
    await insert(asBoss, 'drive/shares', { item: box, user: member.id, role: 'editor' })
    const asMember = await signInOnDevice(server, member)
    await insert(asMember, 'drive/items', {
        name: 'theirs.txt',
        owner: member.id,
        parent: box,
        is_folder: false,
    })

    await openDriveAs(page, boss)
    await openItem(page, 'Team box')
    await chooseAction(page, 'theirs.txt', 'Move to trash')
    await expect(item(page, 'theirs.txt')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(item(page, 'theirs.txt')).toBeVisible()
})

test('an editor who trashes a file of another person learns who can restore it', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const box = await insert(asBoss, 'drive/items', folderRow('Lab box', boss.id))
    await insert(asBoss, 'drive/shares', { item: box, user: member.id, role: 'editor' })
    await insert(asBoss, 'drive/items', {
        name: 'boss.txt',
        owner: boss.id,
        parent: box,
        is_folder: false,
    })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Lab box')
    await chooseAction(page, 'boss.txt', 'Move to trash')
    await expect(item(page, 'boss.txt')).toHaveCount(0)
    // Each new user of a spec has this name
    await expect(page.getByText('New User can restore it from the trash.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

// Trash does not mark what is under a folder at once, so the search must leave it out
test('a folder that goes to the trash from the search leaves it with its contents', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    const box = await insert(own, 'drive/items', folderRow('Quince box', member.id))
    await insert(own, 'drive/items', folderRow('Quince inner', member.id, box))
    await insert(own, 'drive/items', folderRow('Quince kept', member.id))

    await openDriveAs(page, member)
    const search = page.getByTestId('drive-search-input')
    await search.fill('Quince')
    await expect(item(page, 'Quince inner')).toBeVisible()
    await chooseAction(page, 'Quince box', 'Move to trash')
    await expect(item(page, 'Quince box')).toHaveCount(0)

    // A new search: the kept folder proves that the server answered
    await search.fill('')
    await search.fill('Quince')
    await expect(item(page, 'Quince kept')).toBeVisible()
    await expect(item(page, 'Quince box')).toHaveCount(0)
    await expect(item(page, 'Quince inner')).toHaveCount(0)
})
