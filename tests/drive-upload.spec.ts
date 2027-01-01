import { closeSync, ftruncateSync, mkdirSync, openSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import {
    expect,
    holdWrites,
    login,
    loginAs,
    type NewMember,
    navigateToPackage,
    openSettingsItem,
    test,
    watchSaves,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openItem, textFile } from './helpers'

async function openDriveAs(page: Page, member: NewMember) {
    await loginAs(page, member.email, member.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
}

const progress = (page: Page, name: string) =>
    page.getByRole('progressbar', { name: `Uploading ${name}` })

/** Keeps each upload of bytes at the start, until `release`. */
async function holdUploads(page: Page) {
    const gate = Promise.withResolvers<void>()
    await page.route('**/api/files', async route => {
        await gate.promise
        await route.continue()
    })
    return { release: gate.resolve }
}

test('a picked file shows its progress and then the item', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    const uploads = await holdUploads(page)
    await chooseFiles(page, [textFile('report.txt')])
    await expect(progress(page, 'report.txt')).toBeVisible()
    uploads.release()
    await expect(item(page, 'report.txt')).toBeVisible()
    await expect(progress(page, 'report.txt')).toHaveCount(0)
})

test('a cancelled upload leaves no item', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await holdUploads(page)
    await chooseFiles(page, [textFile('never.txt')])
    await expect(progress(page, 'never.txt')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel upload of never.txt' }).click()
    await expect(progress(page, 'never.txt')).toHaveCount(0)
    await expect(page.getByText('No files in this location')).toBeVisible()
})

test('a second try after a lost answer makes no second file', async ({ page, newMember }) => {
    const member = await newMember()
    const writes = await holdWrites(page)
    await openDriveAs(page, member)
    writes.start()
    await chooseFiles(page, [textFile('once.txt')])
    await writes.loseAnswer()
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    writes.stop()
    await retry.click()
    await expect(retry).toHaveCount(0)
    await expect(item(page, 'once.txt')).toHaveCount(1)
    await expect(item(page, 'once (2).txt')).toHaveCount(0)
})

test('a file larger than the storage left is refused before it uploads', async ({
    page,
    startSecondServer,
}, testInfo) => {
    // The limit is for each user, so this test has a server of its own
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await login(page, { startAt: server.url })
    await openSettingsItem(page, 'Storage')
    const limit = page.getByRole('textbox', { name: 'Limit (GB)', exact: true })
    await limit.fill('1')
    await page.getByRole('button', { name: 'Save Limit', exact: true }).click()
    await expect.poll(() => saves).not.toHaveLength(0)

    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    const path = testInfo.outputPath('large.bin')
    const file = openSync(path, 'w')
    // A sparse file: it has the size and no bytes on the disk
    ftruncateSync(file, 1.5 * 1024 ** 3)
    closeSync(file)

    let sent = 0
    page.on('request', request => {
        if (request.method() === 'POST' && request.url().includes('/api/files')) sent += 1
    })
    await chooseFiles(page, path)
    await expect(
        page.getByText(/File is 1\.5 GB\. You have .+ of storage space left\./)
    ).toBeVisible()
    expect(sent).toBe(0)
})

/** Drops files and folders of the disk on the list, as a person does from the computer. */
async function dropPaths(page: Page, paths: string[]) {
    const box = await page.getByTestId('drive-drop-zone').filter({ visible: true }).boundingBox()
    if (!box) throw new Error('the drop zone does not show')
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const data = { items: [], files: paths, dragOperationsMask: 1 }
    const session = await page.context().newCDPSession(page)
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
        await session.send('Input.dispatchDragEvent', { type, ...at, data })
    }
}

test('a dropped folder keeps its tree', async ({ page, newMember }, testInfo) => {
    await openDriveAs(page, await newMember())
    const trip = testInfo.outputPath('trip')
    mkdirSync(`${trip}/photos`, { recursive: true })
    writeFileSync(`${trip}/notes.txt`, 'notes')
    writeFileSync(`${trip}/photos/list.txt`, 'list')

    await dropPaths(page, [trip])
    await openItem(page, 'trip')
    await expect(item(page, 'notes.txt')).toBeVisible()
    await openItem(page, 'photos')
    await expect(item(page, 'list.txt')).toBeVisible()
})

test('an empty folder that the server refuses gives a message', async ({
    page,
    newMember,
}, testInfo) => {
    const writes = await holdWrites(page)
    await openDriveAs(page, await newMember())
    const empty = testInfo.outputPath('empty')
    mkdirSync(empty)
    writes.start()
    await dropPaths(page, [empty])
    await writes.arrived()
    await writes.refuse('rejected')
    await expect(page.getByText('A dropped folder was not made')).toBeVisible()
})
