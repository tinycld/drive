// A large selection: it moves and goes to the trash in parts, with one "Undo"
import type { Page } from '@playwright/test'
import { clickSidebarItem, expect, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { chooseFiles, chooseFolder, item, openDriveAs, openItem, textFile } from './helpers'
import { folderRow, insert } from './seed'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
// More than one part
const FILES = Array.from({ length: 90 }, (_, i) => textFile(`note-${i + 100}.txt`))

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const count = (page: Page, text: string) =>
    page.getByTestId('drive-selection-count').filter({ hasText: new RegExp(`^${text}$`) })

test('90 files move in parts, and one "Undo" takes them all back', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Archive', member.id))
    await openDriveAs(page, member)
    await chooseFiles(page, FILES)
    const uploading = page.getByText(/^Uploading /)
    await expect(uploading).toBeVisible()
    await expect(uploading).toHaveCount(0)

    // All but the folder, which is the first row
    await item(page, 'note-100.txt').click()
    await page.keyboard.press(`${MOD}+a`)
    await item(page, 'Archive').click({ modifiers: [MOD] })
    await expect(count(page, '90 selected')).toBeVisible()
    const bar = page.getByTestId('drive-selection-bar')
    await bar.getByRole('button', { name: 'Move', exact: true }).click()
    await chooseFolder(page, 'Archive', 'Move here')

    await expect(page.getByText('90 items moved.')).toBeVisible()
    await expect(item(page, 'note-100.txt')).toHaveCount(0)

    await press(page, 'Undo')
    await expect(item(page, 'note-100.txt')).toBeVisible()
    await openItem(page, 'Archive')
    // The folder is loaded when it says that it is empty
    await expect(page.getByText('No files in this location')).toBeVisible()
    await expect(page.getByText(/^note-/)).toHaveCount(0)

    await clickSidebarItem(page, 'My Files')
    await item(page, 'note-100.txt').click()
    await page.keyboard.press(`${MOD}+a`)
    await item(page, 'Archive').click({ modifiers: [MOD] })
    await bar.getByRole('button', { name: 'Move to trash', exact: true }).click()

    await expect(page.getByText('90 items are in the trash.')).toBeVisible()
    await expect(item(page, 'Archive')).toBeVisible()
    await expect(item(page, 'note-100.txt')).toHaveCount(0)
    await press(page, 'Undo')
    await expect(item(page, 'note-100.txt')).toBeVisible()
    // The last file is of the last part: the other order puts it in view
    await page.getByRole('button', { name: 'Sort by Name' }).click()
    await expect(item(page, 'note-189.txt')).toBeVisible()
})
