// The actions of the menu of an item. The shares and the folders of another person are seeded (`seed.ts`)
import { readFileSync } from 'node:fs'
import {
    clickSidebarItem,
    expect,
    newUserId,
    ownerOf,
    PHONE,
    signInOnDevice,
    signOut,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    chooseAction,
    chooseFiles,
    chooseFolder,
    heading,
    item,
    makeFolder,
    openDriveAs,
    openItem,
    submitName,
    textFile,
} from './helpers'
import { folderRow, insert, write } from './seed'

test('"Undo" takes one moved file back', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await makeFolder(page, 'Attic')
    await chooseFiles(page, [textFile('lamp.txt')])

    await chooseAction(page, 'lamp.txt', 'Move')
    await chooseFolder(page, 'Attic', 'Move here')
    await expect(page.getByText('“lamp.txt” moved.')).toBeVisible()
    await expect(item(page, 'lamp.txt')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()

    await expect(item(page, 'lamp.txt')).toBeVisible()
})

test('a person makes folders, renames, moves and copies', async ({ page, newMember }) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await makeFolder(page, 'Reports')
    await expect(item(page, 'Reports')).toBeVisible()

    await page.keyboard.press('Shift+F')
    await submitName(page, 'Archive', 'Create')
    await expect(item(page, 'Archive')).toBeVisible()

    await chooseFiles(page, [textFile('notes.txt')])
    await chooseAction(page, 'notes.txt', 'Rename')
    await submitName(page, 'minutes.txt', 'Rename')
    await expect(item(page, 'minutes.txt')).toBeVisible()
    await expect(item(page, 'notes.txt')).toHaveCount(0)

    await chooseAction(page, 'minutes.txt', 'Make a copy')
    await expect(item(page, 'minutes (1).txt')).toBeVisible()

    await item(page, 'minutes.txt').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
    await chooseFolder(page, 'Reports', 'Move here')
    await expect(item(page, 'minutes.txt')).toHaveCount(0)

    await chooseAction(page, 'minutes (1).txt', 'Copy to folder')
    await chooseFolder(page, 'Archive', 'Copy here')
    await openItem(page, 'Archive')
    await expect(item(page, 'minutes (1).txt')).toBeVisible()

    await page.getByRole('button', { name: 'Rename folder' }).filter({ visible: true }).click()
    await submitName(page, 'Old files', 'Rename')
    await expect(heading(page, 'Old files')).toBeVisible()
})

test('a person downloads a file and a folder', async ({ page, newMember }) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await makeFolder(page, 'Bundle')
    await chooseFiles(page, [textFile('one.txt')])

    const file = page.waitForEvent('download')
    await chooseAction(page, 'one.txt', 'Download')
    expect((await file).suggestedFilename()).toBe('one.txt')

    const zip = page.waitForEvent('download')
    await chooseAction(page, 'Bundle', 'Download')
    expect((await zip).suggestedFilename()).toBe('Bundle.zip')
})

test('a person exports a file to PDF', async ({ page, newMember }) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await chooseFiles(page, [textFile('letter.txt')])

    const download = page.waitForEvent('download')
    await chooseAction(page, 'letter.txt', 'Export to PDF')
    const pdf = await download
    expect(pdf.suggestedFilename()).toBe('letter.pdf')
    expect(readFileSync(await pdf.path(), 'utf8').slice(0, 5)).toBe('%PDF-')
})

test('a viewer has no rename, move, trash or share action', async ({ page, newMember, server }) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Looks', boss.id))
    await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role: 'viewer' })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await item(page, 'Looks').getByRole('button', { name: 'More actions for Looks' }).click()
    // The last row of the menu: the menu has the rights of the item now
    await expect(page.getByRole('menuitem', { name: 'Remove from my files' })).toBeVisible()
    for (const name of ['Rename', 'Move', 'Move to trash', 'Share']) {
        await expect(page.getByRole('menuitem', { name, exact: true })).toHaveCount(0)
    }
})

test('a person removes a shared file from the own list, and the owner keeps it', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const file = await insert(asBoss, 'drive/items', {
        name: 'lent.txt',
        owner: boss.id,
        is_folder: false,
    })
    await insert(asBoss, 'drive/shares', { item: file, user: member.id, role: 'viewer' })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await chooseAction(page, 'lent.txt', 'Remove from my files')
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(item(page, 'lent.txt')).toHaveCount(0)

    await signOut(page)
    await openDriveAs(page, boss)
    await expect(item(page, 'lent.txt')).toBeVisible()
})

test('a person who gets a folder sees its files, and a file that comes later', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Given', boss.id))
    const fileRow = (name: string) => ({ name, owner: boss.id, parent: folder, is_folder: false })
    await insert(asBoss, 'drive/items', fileRow('before.txt'))
    await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role: 'viewer' })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Given')
    await expect(item(page, 'before.txt')).toBeVisible()
    await insert(asBoss, 'drive/items', fileRow('later.txt'))
    await expect(item(page, 'later.txt')).toBeVisible()
})

test('a member of a group sees the folder and its file, and loses both after the removal', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const asManager = await ownerOf(server)
    const group = await insert(asManager, 'user_groups', { name: `Crew ${newUserId()}` })
    const seat = await insert(asManager, 'group_members', { group_id: group, user: member.id })
    const folder = await insert(asBoss, 'drive/items', folderRow('Crew box', boss.id))
    await insert(asBoss, 'drive/items', {
        name: 'crew.txt',
        owner: boss.id,
        parent: folder,
        is_folder: false,
    })
    await insert(asBoss, 'drive/shares', { item: folder, group_id: group, role: 'viewer' })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Crew box')
    await expect(item(page, 'crew.txt')).toBeVisible()
    await write(asManager, { op: 'delete', collection: 'group_members', id: seat })
    await expect(item(page, 'crew.txt')).toHaveCount(0)
    await clickSidebarItem(page, 'Shared with me')
    await expect(item(page, 'Crew box')).toHaveCount(0)
})

test('a refused move shows the reason and the item stays', async ({ page, newMember, server }) => {
    const [first, second, member] = [await newMember(), await newMember(), await newMember()]
    const give = async (boss: typeof first, name: string) => {
        const asBoss = await signInOnDevice(server, boss)
        const folder = await insert(asBoss, 'drive/items', folderRow(name, boss.id))
        await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role: 'editor' })
        return { asBoss, folder }
    }
    const from = await give(first, 'From')
    await give(second, 'Elsewhere')
    await insert(from.asBoss, 'drive/items', {
        name: 'stays.txt',
        owner: first.id,
        parent: from.folder,
        is_folder: false,
    })

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'From')
    await chooseAction(page, 'stays.txt', 'Move')
    // No item goes into the tree of another person
    await chooseFolder(page, 'Elsewhere', 'Move here')
    await expect(
        page.getByText('You can move this file only to a folder of the same owner.')
    ).toBeVisible()
    await expect(item(page, 'stays.txt')).toBeVisible()
})

test('a person moves an own file into a folder that is shared with them to edit', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    for (const [name, role] of [
        ['Drop box', 'editor'],
        ['Look box', 'viewer'],
    ]) {
        const folder = await insert(asBoss, 'drive/items', folderRow(String(name), boss.id))
        await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role })
    }
    const asMember = await signInOnDevice(server, member)
    await insert(asMember, 'drive/items', { name: 'mine.txt', owner: member.id, is_folder: false })

    await openDriveAs(page, member)
    await chooseAction(page, 'mine.txt', 'Move')
    const picker = page.getByTestId('choose-folder-dialog')
    await expect(picker.getByRole('button', { name: 'Drop box', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Look box', exact: true })).toHaveCount(0)
    await chooseFolder(page, 'Drop box', 'Move here')
    await expect(item(page, 'mine.txt')).toHaveCount(0)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Drop box')
    await expect(item(page, 'mine.txt')).toBeVisible()
})

test.describe('on a phone', () => {
    test.use({ viewport: PHONE })

    test('the button of a row opens its actions', async ({ page, newMember, server }) => {
        const member = await newMember()
        const own = await signInOnDevice(server, member)
        await insert(own, 'drive/items', folderRow('Pocket', member.id))
        await openDriveAs(page, member)
        await chooseAction(page, 'Pocket', 'Rename')
        await submitName(page, 'Bag', 'Rename')
        await expect(item(page, 'Bag')).toBeVisible()
    })
})
