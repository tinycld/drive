// The parts of drive that other packages show on their own pages. The page of `drivestub` uses each one

import type { Page } from '@playwright/test'
import {
    expect,
    type NewMember,
    setPackageAccess,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { openDriveAs, textFile } from './helpers'
import { folderRow, insert, write } from './seed'

const STUB = '/a/drivestub'
const toast = (page: Page, text: string) => page.getByText(text, { exact: true })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const documentOf = (page: Page) => page.getByTestId('stub-document')

/** The page of the stub with a new document. */
async function openDocument(page: Page) {
    // full load: the page of the stub has no link
    await page.goto(STUB)
    await press(page, 'New stub document')
    await expect(documentOf(page)).toContainText('Untitled.stub')
}

test('the panel with no file takes an upload', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    // full load: the page of the stub has no link
    await page.goto(STUB)
    await expect(page.getByRole('heading', { name: 'A fresh stub.' })).toBeVisible()

    const chooser = page.waitForEvent('filechooser')
    await press(page, 'Upload files')
    await (await chooser).setFiles(textFile('given.txt'))
    await expect(documentOf(page)).toContainText('given.txt')
})

test('a document has the share, the version, the history and the copy', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Share document')
    await expect(page.getByRole('dialog')).toContainText('People with access')
    await press(page, 'Done')

    await press(page, 'Save version')
    await expect(toast(page, 'Version saved')).toBeVisible()
    await expect(page.getByTestId('drive-version')).toHaveCount(1)

    const auto = page.getByRole('switch', { name: 'Automatic versions' })
    await expect(auto).not.toBeChecked()
    await auto.click()
    await expect(auto).toBeChecked()

    await press(page, 'Make a copy')
    await press(page, 'Copy here')
    await expect(documentOf(page)).toContainText('Copy of Untitled.stub')
})

test('a document becomes a template, and a template becomes a document', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Export as template')
    await press(page, 'Save template')
    await expect(toast(page, 'Template saved')).toBeVisible()
    await expect(documentOf(page)).toContainText('Untitled.stub')

    await press(page, 'From template')
    await press(page, 'Create from template: Untitled')
    await expect(documentOf(page)).toContainText('Untitled (1).stub')
})

const panel = (page: Page) => page.getByTestId('drive-detail-panel')
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

/** A file of the boss, which the person has by a share of it or of its folder. */
async function lentFile(
    server: TestServer,
    boss: NewMember,
    person: NewMember,
    { role, isInFolder }: { role: 'editor' | 'viewer'; isInFolder: boolean }
) {
    const asBoss = await signInOnDevice(server, boss)
    const folder = isInFolder
        ? await insert(asBoss, 'drive/items', folderRow('Lent', boss.id))
        : null
    const file = await insert(asBoss, 'drive/items', {
        name: 'lent.stub',
        owner: boss.id,
        parent: folder,
        is_folder: false,
    })
    await insert(asBoss, 'drive/shares', { item: folder ?? file, user: person.id, role })
    return file
}

async function openFileOnStub(page: Page, file: string) {
    // full load: the page of the stub has no link
    await page.goto(`${STUB}?item=${file}`)
    await expect(documentOf(page)).toContainText('lent.stub')
}

test('the details of an own file open in My Files', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Open details')
    await expect(heading(page, 'My Files')).toBeVisible()
    await expect(panel(page)).toContainText('Untitled.stub')
})

test('the details of a shared file open in Shared with me', async ({ page, newMember, server }) => {
    const [boss, member] = [await newMember(), await newMember()]
    const file = await lentFile(server, boss, member, { role: 'viewer', isInFolder: false })
    await openDriveAs(page, member)
    await openFileOnStub(page, file)

    await press(page, 'Open details')
    await expect(heading(page, 'Shared with me')).toBeVisible()
    await expect(panel(page)).toContainText('lent.stub')
})

test('the details of a file in a shared folder open in the folder', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const file = await lentFile(server, boss, member, { role: 'viewer', isInFolder: true })
    await openDriveAs(page, member)
    await openFileOnStub(page, file)

    await press(page, 'Open details')
    await expect(heading(page, 'Lent')).toBeVisible()
    await expect(panel(page)).toContainText('lent.stub')
})

test('the owner renames the document and moves it to the trash', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Rename document')
    await expect(documentOf(page)).toContainText('renamed.stub')

    await press(page, 'Trash document')
    await expect(page.getByText('The page left the file.')).toBeVisible()
    await expect(toast(page, 'Moved to trash')).toBeVisible()
})

test('an editor is asked before the trash takes the file away', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const file = await lentFile(server, boss, member, { role: 'editor', isInFolder: false })
    await openDriveAs(page, member)
    await openFileOnStub(page, file)

    await press(page, 'Trash document')
    const question = page.getByRole('dialog')
    await expect(question).toContainText('Move to trash')
    await question.getByRole('button', { name: 'Move to trash', exact: true }).click()
    await expect(page.getByText('The page left the file.')).toBeVisible()
})

test('a person with no right to write has no rename, no trash and no copy', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const file = await lentFile(server, boss, member, { role: 'viewer', isInFolder: false })
    await setPackageAccess(server, member.id, 'drive', 'readonly')
    await openDriveAs(page, member)
    await openFileOnStub(page, file)
    // The file and its place are loaded when this button is there
    await expect(page.getByRole('button', { name: 'Open details', exact: true })).toBeVisible()

    for (const name of ['Rename document', 'Trash document', 'Make a copy']) {
        await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
    }
})

test('an own file in a trashed folder has no details to open, and the page says so', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    const folder = await insert(own, 'drive/items', folderRow('Old', member.id))
    const file = await insert(own, 'drive/items', {
        name: 'lent.stub',
        owner: member.id,
        parent: folder,
        is_folder: false,
    })
    await write(own, {
        op: 'update',
        collection: 'drive/items',
        id: folder,
        set: { trashed_at: Date.now() },
    })
    await openDriveAs(page, member)
    await openFileOnStub(page, file)

    await press(page, 'Open details')
    await expect(
        toast(page, 'This file is in the trash. You cannot open its details.')
    ).toBeVisible()
    await expect(documentOf(page)).toContainText('lent.stub')
})
