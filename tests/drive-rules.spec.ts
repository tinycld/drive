// The rules of drive, made in the builder of core, and their help topic
import {
    clickSidebarItem,
    expect,
    login,
    navigateToPackage,
    openSettingsItem,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, makeFolder, openDriveAs, openItem, textFile } from './helpers'

test('a rule moves an uploaded file into a folder', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await makeFolder(page, 'Invoices')
    await expect(item(page, 'Invoices')).toBeVisible()
    await openItem(page, 'Invoices')
    const folderId = new URL(page.url()).pathname.split('/').pop() ?? ''

    await openSettingsItem(page, 'Rules')
    await page.getByTestId('rule-new').click()
    await page.getByTestId('rule-name').fill('File the invoices')
    await page.getByRole('button', { name: /^Trigger: / }).click()
    await page.getByTestId('trigger-option-drive:file-added').click()
    await page.getByRole('button', { name: /^Field: / }).click()
    await page.getByTestId('condition-field-option-name').click()
    await page.getByRole('button', { name: /^Operator: / }).click()
    await page.getByRole('menuitem', { name: 'contains', exact: true }).click()
    await page.getByRole('textbox', { name: 'Condition value' }).fill('invoice')
    await page.getByRole('button', { name: 'add action', exact: true }).click()
    await page.getByTestId('action-option-drive:move-to-folder').click()
    // Core has no picker for a record of a package, so the person types the id of the folder
    await page.getByTestId('rule-param-parent').getByRole('textbox').fill(folderId)
    await page.getByTestId('rule-builder-save').click()
    await expect(page.getByTestId('rule-builder')).toHaveCount(0)

    // Drive opens again at the folder that showed last
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'Invoices') })
    await clickSidebarItem(page, 'My Files')
    await expect(heading(page, 'My Files')).toBeVisible()
    await chooseFiles(page, [textFile('notes.txt'), textFile('invoice-7.txt')])
    await expect(item(page, 'notes.txt')).toBeVisible()
    // The rule takes the file out of My Files
    await expect(item(page, 'invoice-7.txt')).toHaveCount(0)
    await openItem(page, 'Invoices')
    await expect(item(page, 'invoice-7.txt')).toBeVisible()
    await expect(item(page, 'notes.txt')).toHaveCount(0)
})

test('the rules help topic of drive is searchable and renders', async ({ page }) => {
    await login(page)
    await page.getByTestId('nav-help').click()
    const topic = page.getByTestId('help-topics').locator('a[href$="/a/help/drive/rules"]')

    await page.getByPlaceholder('Search help topics').fill('drive rules')
    await expect(topic).toContainText('Drive rules')
    await topic.click()

    await expect(heading(page, 'Drive rules')).toBeVisible()
    await expect(heading(page, 'When a file is added')).toBeVisible()
})
