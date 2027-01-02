// The versions of a file. `drivestub` has the kind that shows and compares its type of file. The share of one test is a
// write of the API as the owner: what that test is about is the screen of the viewer

import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    newUserId,
    PHONE,
    setPackageAccess,
    signInOnDevice,
    signOut,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseAction, chooseFiles, heading, item, openDriveAs } from './helpers'
import { insert } from './seed'

const stub = (name: string, words: string) => ({
    name,
    mimeType: 'application/x-drivestub',
    buffer: Buffer.from(words),
})

const versions = (page: Page) => page.getByTestId('drive-version')
const shown = (page: Page, name: string) => page.frameLocator(`iframe[title="Preview of ${name}"]`)

async function uploadNewVersion(page: Page, name: string, words: string) {
    await item(page, name)
        .getByRole('button', { name: `More actions for ${name}` })
        .click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('menuitem', { name: 'Upload new version' }).click()
    await (await chooser).setFiles(stub(name, words))
    await expect(page.getByText('New version uploaded')).toBeVisible()
    // Else the message of a second upload is one of two
    await page.getByRole('button', { name: 'Dismiss notification' }).click()
    await expect(page.getByText('New version uploaded')).toHaveCount(0)
}

async function openHistory(page: Page, name: string) {
    await chooseAction(page, name, 'Info')
    await page.getByRole('tab', { name: 'Versions' }).click()
    await page.getByRole('button', { name: 'Open version history' }).click()
    await expect(versions(page).first()).toBeVisible()
}

/** A file of the stub with the words "first", and then "second". */
async function twoContents(page: Page, name: string) {
    await chooseFiles(page, [stub(name, 'first words')])
    await expect(item(page, name)).toBeVisible()
    await uploadNewVersion(page, name, 'second words')
}

test('the history opens from the details, and goes back to the list', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'note.stub')

    await openHistory(page, 'note.stub')
    // The upload kept the content that was there before
    await expect(versions(page)).toHaveCount(1)
    await expect(page.getByText('Today')).toBeVisible()
    await expect(shown(page, 'note.stub').getByText('first words')).toBeVisible()

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(item(page, 'note.stub')).toBeVisible()
    await expect(heading(page, 'My Files')).toBeVisible()
})

test('a label stays after a reload', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'plan.stub')
    await openHistory(page, 'plan.stub')

    await page.getByRole('button', { name: 'Rename version' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('Approved')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(versions(page).filter({ hasText: 'Approved' })).toBeVisible()

    await page.reload()
    await expect(versions(page).filter({ hasText: 'Approved' })).toBeVisible()
})

test('a restore changes the content and adds versions', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'draft.stub')
    await openHistory(page, 'draft.stub')
    await expect(versions(page)).toHaveCount(1)

    await page.getByRole('button', { name: 'Restore version' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click()
    await expect(item(page, 'draft.stub')).toBeVisible()

    await openHistory(page, 'draft.stub')
    // The content of before the restore, and the restored one
    await expect(versions(page)).toHaveCount(3)
    await expect(versions(page).first()).toContainText('Restored from Version 1')
    await expect(shown(page, 'draft.stub').getByText('first words')).toBeVisible()
})

test('compare shows the change of the stub', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'diff.stub')
    await openHistory(page, 'diff.stub')

    await page.getByRole('button', { name: 'vs. current' }).click()
    await expect(shown(page, 'diff.stub').locator('del')).toHaveText('first words')
    await expect(shown(page, 'diff.stub').locator('ins')).toHaveText('second words')

    await page.getByRole('button', { name: 'vs. previous' }).click()
    // Each new user of a spec has this name
    await expect(page.getByTestId('drive-changed-by')).toContainText('New User')
})

test('on a phone a version opens over the list, and Back returns', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'small.stub')
    await openHistory(page, 'small.stub')
    await page.setViewportSize(PHONE)
    await expect(page.locator('iframe')).toHaveCount(0)

    await versions(page).click()
    await expect(shown(page, 'small.stub').getByText('first words')).toBeVisible()
    await expect(versions(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Restore version' })).toBeVisible()

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(versions(page)).toHaveCount(1)
})

test('an admin turns automatic versions on and off', async ({ page, newMember }) => {
    const admin = await newMember('admin')
    await openDriveAs(page, admin)
    // full load: the screen of a setting has no link on the page of drive
    await page.goto('/a/settings/drive/versions')
    const toggle = page.getByRole('switch', { name: 'Automatically version documents' })
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    // full load: the value comes from the server again
    await page.reload()
    await expect(toggle).not.toBeChecked()
})

test('a member does not see the setting of the versions', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    // full load: a member has no link to the screen
    await page.goto('/a/settings/drive/versions')
    await expect(page.getByText('Only an owner or admin can change this.')).toBeVisible()
    await expect(page.getByRole('switch')).toHaveCount(0)
})

const historyChanges = (page: Page) =>
    page.getByRole('button', { name: /^(Rename|Restore) version$/ })

const itemIdOf = (page: Page) => new URL(page.url()).pathname.split('/').pop() ?? ''

test('on a phone two older versions compare', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'old.stub')
    await uploadNewVersion(page, 'old.stub', 'third words')
    await uploadNewVersion(page, 'old.stub', 'fourth words')
    await openHistory(page, 'old.stub')
    await page.setViewportSize(PHONE)
    await expect(versions(page)).toHaveCount(3)

    // The list has the newest first: these are the two oldest
    await versions(page).nth(2).click()
    await page.getByRole('button', { name: 'Compare with…' }).click()
    await expect(page.getByText('Tap a version to compare it with Version 1.')).toBeVisible()
    await versions(page).nth(1).click()

    await expect(shown(page, 'old.stub').locator('del')).toHaveText('first words')
    await expect(shown(page, 'old.stub').locator('ins')).toHaveText('second words')
})

test('a viewer of a file sees its history and cannot change it', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, viewer] = [await newMember(), await newMember()]
    await openDriveAs(page, boss)
    await twoContents(page, 'seen.stub')
    await openHistory(page, 'seen.stub')
    await expect(historyChanges(page)).toHaveCount(2)
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/shares', { item: itemIdOf(page), user: viewer.id, role: 'viewer' })

    await signOut(page)
    await openDriveAs(page, viewer)
    await clickSidebarItem(page, 'Shared with me')
    await openHistory(page, 'seen.stub')

    await expect(page.getByRole('button', { name: 'Download version' })).toBeVisible()
    await expect(historyChanges(page)).toHaveCount(0)
})

test('a readonly person sees a history and cannot change it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await twoContents(page, 'kept.stub')
    await setPackageAccess(server, member.id, 'drive', 'readonly')
    await openHistory(page, 'kept.stub')

    await expect(page.getByRole('button', { name: 'Download version' })).toBeVisible()
    await expect(historyChanges(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Back' }).click()
    await item(page, 'kept.stub')
        .getByRole('button', { name: 'More actions for kept.stub' })
        .click()
    await expect(page.getByRole('menuitem', { name: 'Info' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Upload new version' })).toHaveCount(0)
})

test('the history of an item in the trash has no change of it', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await twoContents(page, 'gone.stub')
    await openHistory(page, 'gone.stub')
    const address = page.url()
    await page.getByRole('button', { name: 'Back' }).click()
    await chooseAction(page, 'gone.stub', 'Move to trash')
    await expect(item(page, 'gone.stub')).toHaveCount(0)

    // full load: an item in the trash has no link to its history
    await page.goto(address)
    await expect(page.getByRole('button', { name: 'Download version' })).toBeVisible()
    await expect(historyChanges(page)).toHaveCount(0)
})

test('the history of a file that does not exist says so', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    // full load: no link of the app names such a file
    await page.goto(`/a/drive/history/${newUserId()}`)
    await expect(page.getByText('This file does not exist.')).toBeVisible()

    await page.getByRole('button', { name: 'Back to Drive' }).click()
    await expect(heading(page, 'My Files')).toBeVisible()
})

test('a preview address of a file that does not exist says so', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    // full load: a link from outside the app
    await page.goto(`/a/drive?file=${newUserId()}&preview=1`)
    await expect(page.getByText('This file does not exist.')).toBeVisible()
})
