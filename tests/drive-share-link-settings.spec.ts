import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { revealDriveRow } from './helpers'

// The public link settings in the share dialog, all through the UI: the owner
// makes a link for a folder, sets and removes its expiry, sees the link's use
// after an anonymous visitor opens it, and revokes it.
//
// Not covered here: the download count going up and the refusal of an expired
// link. A folder link serves no file, and the dialog offers no date in the
// past. The Go tests cover both (server/share_link_counters_test.go,
// server/endpoints_share_otp_test.go).

async function createFolderViaUI(page: Page, name: string) {
    await page.getByRole('button', { name: 'New folder' }).click()
    const nameInput = page.getByPlaceholder('Untitled folder')
    await expect(nameInput).toBeVisible()
    await nameInput.fill(name)
    await page.getByRole('button', { name: 'Create' }).click()
}

async function openShareDialog(page: Page, name: string) {
    const row = await revealDriveRow(page, name)
    await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Share' }).click()
    const dialog = page.getByTestId('share-dialog')
    await expect(dialog).toBeVisible()
    return dialog
}

async function chooseExpiry(page: Page, dialog: Locator, option: string) {
    await dialog.getByRole('button', { name: /^Link expiry:/ }).click()
    await page.getByRole('menuitem', { name: option, exact: true }).click()
}

test('owner sets the expiry of a public link and sees its use', async ({
    page,
    context,
    browser,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await login(page)
    await navigateToPackage(page, 'drive')

    const folderName = `link-settings-${Date.now()}`
    await createFolderViaUI(page, folderName)
    const dialog = await openShareDialog(page, folderName)

    await dialog.getByText('Restricted', { exact: true }).click()
    await expect(dialog.getByText('Anyone with the link', { exact: true })).toBeVisible()
    const expiryButton = dialog.getByRole('button', { name: /^Link expiry:/ })
    await expect(expiryButton).toHaveText('Never expires')
    await expect(dialog.getByTestId('share-link-usage')).toHaveText('0 downloads · Not opened yet')

    await chooseExpiry(page, dialog, 'In 7 days')
    await expect(expiryButton).toHaveText(/^Expires /)

    await dialog.getByText('Copy public link', { exact: true }).click()
    // The footer button shows the same label, so two match.
    await expect(dialog.getByText('Copied!', { exact: true }).first()).toBeVisible()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    expect(url).toMatch(/\/p\/drive\/share\/[0-9a-f]{64}$/)

    const visitorContext = await browser.newContext()
    try {
        const visitor = await visitorContext.newPage()
        await visitor.goto(new URL(url).pathname)
        await expect(visitor.getByText(folderName).first()).toBeVisible()
    } finally {
        await visitorContext.close()
    }

    // The server writes the counters with no realtime event, so the dialog
    // reads them again when it opens.
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await openShareDialog(page, folderName)
    await expect(dialog.getByTestId('share-link-usage')).toHaveText(/^0 downloads · Last opened /)

    await chooseExpiry(page, dialog, 'Never')
    await expect(expiryButton).toHaveText('Never expires')

    await dialog.getByText('Revoke', { exact: true }).click()
    await expect(dialog.getByText('Restricted', { exact: true })).toBeVisible()
})
