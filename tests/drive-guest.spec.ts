// What a guest sees: only what is shared with them, with the actions of the role of each share. The guest comes by the
// normal invitation. Drive has no screen that gives a share to a person of this spec, so the shares are API writes

import type { Page } from '@playwright/test'
import {
    changeRole,
    clickSidebarItem,
    expect,
    holdWrites,
    loginAs,
    type NewMember,
    navigateToPackage,
    PHONE,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    chooseFiles,
    heading,
    item,
    makeFolder,
    openDriveAs,
    openItem,
    submitName,
    textFile,
} from './helpers'
import { fileOp, folderRow, insert, write } from './seed'

const button = (page: Page, name: string) =>
    page.getByRole('button', { name, exact: true }).filter({ visible: true })
const sidebar = (page: Page) => page.getByTestId('package-sidebar-mounted')
const rightsKnown = (page: Page) => page.getByTestId('drive-rights-known').filter({ visible: true })
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

/** A folder "Kit" that the guest can edit, and a folder "Look" that the guest can only read. */
async function sharedWithGuest(
    server: TestServer,
    newMember: (role?: 'guest') => Promise<NewMember>
) {
    const boss = await newMember()
    const guest = await newMember('guest')
    const asBoss = await signInOnDevice(server, boss)
    const kit = await insert(asBoss, 'drive/items', folderRow('Kit', boss.id))
    const look = await insert(asBoss, 'drive/items', folderRow('Look', boss.id))
    await write(asBoss, fileOp('kit.txt', boss.id, kit), fileOp('look.txt', boss.id, look))
    await insert(asBoss, 'drive/shares', { item: kit, user: guest.id, role: 'editor' })
    await insert(asBoss, 'drive/shares', { item: look, user: guest.id, role: 'viewer' })
    return guest
}

async function openDriveAsGuest(page: Page, guest: NewMember) {
    await loginAs(page, guest.email, guest.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'Shared with me') })
}

async function openMenu(page: Page, name: string) {
    await item(page, name)
        .getByRole('button', { name: `More actions for ${name}` })
        .click()
    await expect(menuItem(page, 'Info')).toBeVisible()
}

test('a guest starts at "Shared with me" and reads a folder with a viewer share', async ({
    page,
    newMember,
    server,
}) => {
    const guest = await sharedWithGuest(server, newMember)
    await openDriveAsGuest(page, guest)
    await expect(item(page, 'Kit')).toBeVisible()
    await expect(item(page, 'Look')).toBeVisible()
    await expect(sidebar(page).getByText('Shared with me', { exact: true })).toBeVisible()
    await expect(sidebar(page).getByText('My Files', { exact: true })).toHaveCount(0)
    await expect(sidebar(page).getByText('Trash', { exact: true })).toHaveCount(0)
    await expect(rightsKnown(page)).toBeVisible()
    await expect(button(page, 'New')).toHaveCount(0)
    await expect(button(page, 'Upload')).toHaveCount(0)

    await openItem(page, 'Look')
    await expect(item(page, 'look.txt')).toBeVisible()
    await expect(button(page, 'Breadcrumb: Shared with me')).toBeVisible()
    await expect(rightsKnown(page)).toBeVisible()
    await expect(button(page, 'New')).toHaveCount(0)
    await expect(button(page, 'New folder')).toHaveCount(0)
    await expect(button(page, 'Upload')).toHaveCount(0)
    await openMenu(page, 'look.txt')
    await expect(menuItem(page, 'Download')).toBeVisible()
    await expect(menuItem(page, 'Add star')).toBeVisible()
    for (const name of ['Rename', 'Move', 'Move to trash', 'Share', 'Make a copy']) {
        await expect(menuItem(page, name)).toHaveCount(0)
    }
})

test('a guest with an editor share adds, renames and trashes in the folder', async ({
    page,
    newMember,
    server,
}) => {
    const guest = await sharedWithGuest(server, newMember)
    const writes = await holdWrites(page)
    await openDriveAsGuest(page, guest)
    await openItem(page, 'Kit')
    await expect(item(page, 'kit.txt')).toBeVisible()
    await expect(button(page, 'New')).toBeVisible()

    // Before the server gives the file to the owner of the folder, it is a file of the guest in the client. An upload has
    // no dialog that would stay over the row
    writes.start()
    await chooseFiles(page, [textFile('added.txt')])
    await writes.arrived()
    await expect(item(page, 'added.txt')).toBeVisible()
    await expect(item(page, 'added.txt').getByText('me', { exact: true })).toHaveCount(0)
    await openMenu(page, 'added.txt')
    await expect(menuItem(page, 'Share')).toHaveCount(0)
    await expect(menuItem(page, 'Make a copy')).toHaveCount(0)
    await page.keyboard.press('Escape')
    writes.stop()
    await writes.accept()

    await makeFolder(page, 'Mine')
    await expect(item(page, 'Mine')).toBeVisible()

    // The rows of access of the new file are there with its answer
    await openMenu(page, 'added.txt')
    await expect(menuItem(page, 'Share')).toHaveCount(0)
    await menuItem(page, 'Rename').click()
    await submitName(page, 'renamed.txt', 'Rename')
    await expect(item(page, 'renamed.txt')).toBeVisible()

    await openMenu(page, 'kit.txt')
    await menuItem(page, 'Move to trash').click()
    // Only the owner of the folder can restore it
    await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Move to trash', exact: true })
        .click()
    await expect(item(page, 'kit.txt')).toHaveCount(0)

    await clickSidebarItem(page, 'Shared with me')
    await expect(heading(page, 'Shared with me')).toBeVisible()
    await expect(item(page, 'Kit')).toBeVisible()
})

test('a guest on a phone starts at "Shared with me" and goes back there', async ({
    page,
    newMember,
    server,
}) => {
    const guest = await sharedWithGuest(server, newMember)
    await openDriveAsGuest(page, guest)
    await page.setViewportSize(PHONE)
    await openItem(page, 'Kit')
    await expect(item(page, 'kit.txt')).toBeVisible()
    await expect(button(page, 'Upload')).toBeVisible()
    await button(page, 'Go up').click()
    await expect(heading(page, 'Shared with me')).toBeVisible()

    await button(page, 'Open sidebar').click()
    await expect(page.getByText('Recent', { exact: true }).filter({ visible: true })).toBeVisible()
    await expect(page.getByText('My Files', { exact: true }).filter({ visible: true })).toHaveCount(
        0
    )
})

// No screen gives a member with files the role of a guest in one step, so the owner changes it through the API
test('a member who is a guest now still has "My Files", with no "New"', async ({
    page,
    newMember,
    server,
}) => {
    const was = await newMember()
    const asWas = await signInOnDevice(server, was)
    const before = await insert(asWas, 'drive/items', folderRow('Before', was.id))
    await write(asWas, fileOp('mine.txt', was.id), fileOp('inside.txt', was.id, before))
    await changeRole(server, was.id, 'guest')

    await openDriveAs(page, was)
    await expect(item(page, 'Before')).toBeVisible()
    await expect(rightsKnown(page)).toBeVisible()
    await expect(button(page, 'New')).toHaveCount(0)
    await expect(button(page, 'Upload')).toHaveCount(0)
    await expect(sidebar(page).getByText('My Files', { exact: true })).toBeVisible()
    await expect(sidebar(page).getByText('Trash', { exact: true })).toHaveCount(0)

    // The server permits a guest nothing on an own file that no share reaches
    const closed = ['Rename', 'Move', 'Move to trash', 'Share', 'Add star', 'Make a copy']
    await expect(button(page, 'Star mine.txt')).toHaveCount(0)
    await openMenu(page, 'mine.txt')
    await expect(menuItem(page, 'Download')).toBeVisible()
    for (const name of closed) await expect(menuItem(page, name)).toHaveCount(0)
    await page.keyboard.press('Escape')

    // A folder, because a seeded file has no bytes and so no "Download" in the bar
    await item(page, 'Before').click()
    const bar = page.getByTestId('drive-selection-bar')
    await expect(bar.getByRole('button', { name: 'Download', exact: true })).toBeVisible()
    for (const name of closed) {
        await expect(bar.getByRole('button', { name, exact: true })).toHaveCount(0)
    }
    await page.keyboard.press('Escape')

    await openItem(page, 'Before')
    await expect(button(page, 'Breadcrumb: My Files')).toBeVisible()

    await page.setViewportSize(PHONE)
    await expect(item(page, 'inside.txt')).toBeVisible()
    await openMenu(page, 'inside.txt')
    for (const name of closed) await expect(menuItem(page, name)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await button(page, 'Go up').click()
    await expect(heading(page, 'My Files')).toBeVisible()
})
