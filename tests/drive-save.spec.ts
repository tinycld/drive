// "Save to Drive" on the preview of a file of another package. The page of `drivestub` shows such a preview

import type { Page } from '@playwright/test'
import {
    expect,
    loginAs,
    navigateToPackage,
    newMemberOf,
    ownerOf,
    setPackageAccess,
    signInOnDevice,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openDriveAs, openItem, textFile } from './helpers'
import { folderRow, insert } from './seed'

const STUB = '/a/drivestub'
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save to Drive', exact: true })
const toast = (page: Page, text: string) => page.getByText(text, { exact: true })

/** The preview of a file that the stub shows as one of its own. It returns the address of the page. */
async function openAttachment(page: Page, origin = '') {
    // full load: the page of the stub has no link
    await page.goto(`${origin}${STUB}`)
    const chooser = page.waitForEvent('filechooser')
    await press(page, 'Upload files')
    await (await chooser).setFiles(textFile('given.txt'))
    await press(page, 'Preview attachment')
}

const openMyFiles = async (page: Page) => {
    await press(page, 'Close preview')
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
}

test('a file of another package goes into a chosen folder', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Kept', member.id))
    await openDriveAs(page, member)
    await openAttachment(page)

    await saveButton(page).click()
    const dialog = page.getByTestId('choose-folder-dialog')
    await dialog.getByRole('button', { name: 'Kept', exact: true }).click()
    await dialog.getByRole('button', { name: 'Save here' }).click()
    await expect(toast(page, 'Saved to Drive')).toBeVisible()
    await expect(dialog).toHaveCount(0)

    await openMyFiles(page)
    await openItem(page, 'Kept')
    await expect(item(page, 'attached.txt')).toBeVisible()
})

test('a save shows its progress, and a cancel ends it', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await openAttachment(page)
    // The upload gets no answer, so the save stays at its start
    const asked: string[] = []
    await page.route('**/api/files', route => {
        asked.push(route.request().method())
    })

    await saveButton(page).click()
    // Two fast presses are one save
    await page.getByRole('button', { name: 'Save here', exact: true }).dblclick()
    await expect(page.getByText(/^Saving…( \d+%)?$/)).toBeVisible()
    await expect.poll(() => asked).toEqual(['POST'])
    const aborted = page.waitForEvent('requestfailed', request =>
        request.url().endsWith('/api/files')
    )
    await page.getByTestId('choose-folder-dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByTestId('choose-folder-dialog')).toHaveCount(0)
    // The request of the upload ends, and not only the dialog
    await aborted
    expect(asked).toEqual(['POST'])

    await openMyFiles(page)
    await expect(item(page, 'given.txt')).toBeVisible()
    await expect(item(page, 'attached.txt')).toHaveCount(0)
    await expect(toast(page, 'Could not save to Drive')).toHaveCount(0)
})

// The limit is one for each user of the server, so the test has a server of its own
test('a full storage is told', async ({ page, startSecondServer }) => {
    const second = await startSecondServer()
    const member = await newMemberOf(second)
    await loginAs(page, member.email, member.password, {
        startAt: `${second.url}/a/drive`,
        landed: heading(page, 'My Files'),
    })
    await openAttachment(page, second.url)
    // The upload of 10 bytes is there, and a second one has no room
    await insert(await ownerOf(second), 'core/settings', {
        app: 'core',
        name: 'storage_limit_bytes',
        value: 15,
    })

    await saveButton(page).click()
    await press(page, 'Save here')
    await expect(toast(page, 'Could not save to Drive')).toBeVisible()
})

test('a person without full access to drive has no such button', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await openAttachment(page)
    await expect(saveButton(page)).toBeVisible()
    // The change comes live, so the preview that is open loses the button
    await setPackageAccess(server, member.id, 'drive', 'readonly')

    await expect(saveButton(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Close preview' })).toBeVisible()
})

test('a file of drive has no such button', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('own.txt')])
    await item(page, 'own.txt').dblclick()
    // The actions of the packages are there when one of drive is
    const preview = page.getByTestId('file-preview-modal')
    await expect(preview.getByRole('button', { name: 'Export to PDF' })).toBeVisible()
    await expect(saveButton(page)).toHaveCount(0)
})
