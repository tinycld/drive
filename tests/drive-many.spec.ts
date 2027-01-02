// Many files at one time: an upload, and a large selection that moves and goes to the trash in parts, with one "Undo"
import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    type NewMember,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, chooseFolder, item, openDriveAs, openItem, textFile } from './helpers'
import { countRowDraws, rowDraws } from './row-draws'
import { fileOp, folderRow, insert, write } from './seed'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
// More than one part
const NAMES = Array.from({ length: 90 }, (_, i) => `note-${i + 100}.txt`)

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const count = (page: Page, text: string) =>
    page.getByTestId('drive-selection-count').filter({ hasText: new RegExp(`^${text}$`) })

// The server limits the messages of a connection, and the client holds back the ones above the limit: each message for
// each file makes a large upload slower
test('an upload of many files asks for no free bytes and no new live list for each file', async ({
    page,
    newMember,
}) => {
    const sent: string[] = []
    page.on('websocket', socket =>
        socket.on('framesent', frame => sent.push(String(frame.payload)))
    )
    await openDriveAs(page, await newMember())
    await expect(page.getByText('No files in this location')).toBeVisible()
    sent.length = 0
    await chooseFiles(
        page,
        NAMES.slice(0, 30).map(name => textFile(name))
    )
    await expect(item(page, 'note-129.txt')).toBeVisible()
    await expect(page.getByText(/^Uploading /)).toHaveCount(0)

    const count = (text: string) => sent.filter(frame => frame.includes(text)).length
    // One write for each file, and a few of each of these for the full upload
    expect(count('"t":"write"')).toBe(30)
    expect(count('core.storageHeadroom')).toBeLessThanOrEqual(5)
    expect(count('"collection":"drive/item_state"')).toBeLessThanOrEqual(3)
})

// "Archive" and 90 files in My Files, with all the files selected
async function selectNinety(page: Page, member: NewMember, server: TestServer) {
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Archive', member.id))
    // Not uploaded: the upload is not what this tests, and the server's limit of messages makes it long for 90 files
    await write(own, ...NAMES.map(name => fileOp(name, member.id)))
    await openDriveAs(page, member)

    // All but the folder, which is the first row
    await item(page, 'note-100.txt').click()
    await page.keyboard.press(`${MOD}+a`)
    await item(page, 'Archive').click({ modifiers: [MOD] })
    await expect(count(page, '90 selected')).toBeVisible()
}

// The server sends each moved row alone. A page that draws all its rows for each one freezes a slow computer
test('a move of 90 files does not draw each row for each file', async ({
    page,
    newMember,
    server,
}) => {
    await countRowDraws(page)
    await selectNinety(page, await newMember(), server)
    const bar = page.getByTestId('drive-selection-bar')
    await bar.getByRole('button', { name: 'Move', exact: true }).click()
    const before = await rowDraws(page)
    // The count sees the rows
    expect(before).toBeGreaterThan(0)

    await chooseFolder(page, 'Archive', 'Move here')
    await expect(page.getByText('90 items moved.')).toBeVisible()
    await expect(item(page, 'note-100.txt')).toHaveCount(0)

    // At most one draw for each moved file. All the rows on the screen for each file is some thousands
    expect((await rowDraws(page)) - before).toBeLessThanOrEqual(NAMES.length)
})

test('90 files move in parts, and one "Undo" takes them all back', async ({
    page,
    newMember,
    server,
}) => {
    await selectNinety(page, await newMember(), server)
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
