// How a file opens: the preview with its address, and the opener that a peer gives. `drivestub` gives an opener for its
// own type of file

import type { Page } from '@playwright/test'
import { expect, PHONE, setPackageAccess, test } from '@tinycld/core/e2e-helpers'
import {
    chooseAction,
    chooseFiles,
    item,
    openDriveAs,
    filePreview as preview,
    textFile,
} from './helpers'

const closePreview = (page: Page) => page.getByRole('button', { name: 'Close preview' })
const stubFile = (name: string) => ({
    name,
    mimeType: 'application/x-drivestub',
    buffer: Buffer.from('words of the stub'),
})

// the address is the subject: it names the file and the preview, so that a reload opens them again
test('a double click opens the preview, and its address opens it again', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('first.txt'), textFile('second.txt')])
    await expect(item(page, 'second.txt')).toBeVisible()

    await item(page, 'first.txt').dblclick()
    await expect(preview(page).getByText('first.txt')).toBeVisible()
    await expect(page).toHaveURL(/[?&]file=\w+/)
    await expect(page).toHaveURL(/[?&]preview=1/)
    const firstAddress = page.url()

    await page.getByRole('button', { name: 'Next file' }).click()
    await expect(preview(page).getByText('second.txt')).toBeVisible()
    await expect(page).not.toHaveURL(firstAddress)

    await page.reload()
    await expect(preview(page).getByText('second.txt')).toBeVisible()
    await closePreview(page).click()
    await expect(preview(page)).toHaveCount(0)
    await expect(page).not.toHaveURL(/preview=/)
    await expect(item(page, 'first.txt')).toBeVisible()
})

test('a file with an opener opens in its app, and the menu still has the preview', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [stubFile('plan.stub')])
    await expect(item(page, 'plan.stub')).toBeVisible()

    await item(page, 'plan.stub').dblclick()
    await expect(page.getByText('The stub opened plan.stub')).toBeVisible()
    await expect(preview(page)).toHaveCount(0)

    await chooseAction(page, 'plan.stub', 'Preview')
    // A file with no viewer shows its name in the toolbar and again in the card
    await expect(preview(page)).toContainText('plan.stub')
    // The preview stays a preview, and has the button of the opener. The first message goes, so that the count is of the button
    await page.getByRole('button', { name: 'Dismiss notification' }).click()
    await expect(page.getByText('The stub opened plan.stub')).toHaveCount(0)
    await preview(page).getByRole('button', { name: 'Open in Stub' }).click()
    await expect(page.getByText('The stub opened plan.stub')).toBeVisible()
    await expect(preview(page)).toHaveCount(0)

    await item(page, 'plan.stub')
        .getByRole('button', { name: 'More actions for plan.stub' })
        .click()
    await expect(page.getByRole('menuitem', { name: 'Open in Stub' })).toBeVisible()
})

test('a package that fails does not break the menu or the open', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [stubFile('throws-check.stub'), stubFile('throws-open.stub')])
    await expect(item(page, 'throws-open.stub')).toBeVisible()

    await item(page, 'throws-check.stub')
        .getByRole('button', { name: 'More actions for throws-check.stub' })
        .click()
    await expect(page.getByRole('menuitem', { name: 'Open in Stub' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Check in Stub' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await item(page, 'throws-open.stub').dblclick()
    await expect(preview(page)).toContainText('throws-open.stub')
})

test('a person with no access to a package does not see its actions', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    await setPackageAccess(server, member.id, 'drivestub', 'none')
    await openDriveAs(page, member)
    await chooseFiles(page, [stubFile('mine.stub')])
    await expect(item(page, 'mine.stub')).toBeVisible()

    await item(page, 'mine.stub')
        .getByRole('button', { name: 'More actions for mine.stub' })
        .click()
    await expect(page.getByRole('menuitem', { name: 'Preview', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Open in Stub' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await item(page, 'mine.stub').dblclick()
    await expect(preview(page)).toContainText('mine.stub')
})

test('a file with no opener has no action of the stub', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('plain.txt')])
    await item(page, 'plain.txt')
        .getByRole('button', { name: 'More actions for plain.txt' })
        .click()
    await expect(page.getByRole('menuitem', { name: 'Preview', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Open in Stub' })).toHaveCount(0)
})

test('the preview of a document exports it', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('letter.txt')])
    await item(page, 'letter.txt').dblclick()

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export to PDF' }).click()
    expect((await download).suggestedFilename()).toBe('letter.pdf')
})

test.describe('on a phone', () => {
    test('the preview covers the tab bar', async ({ page, newMember }) => {
        await openDriveAs(page, await newMember())
        await chooseFiles(page, [textFile('small.txt')])
        await page.setViewportSize(PHONE)

        await item(page, 'small.txt').click()
        await expect(preview(page)).toBeVisible()
        const box = await preview(page).boundingBox()
        expect(box?.height).toBe(PHONE.height)
        expect(box?.width).toBe(PHONE.width)
    })
})
