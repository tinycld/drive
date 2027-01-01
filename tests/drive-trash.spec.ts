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
