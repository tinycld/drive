// The rules of drive, made in the builder of core, and their help topic
import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    login,
    navigateToPackage,
    openSettingsItem,
    signOut,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    chooseAction,
    chooseFiles,
    heading,
    item,
    makeFolder,
    openDriveAs,
    openItem,
    textFile,
} from './helpers'
import { addAddress, chooseRole, done, openShare } from './share-steps'

const destination = (page: Page) =>
    page.getByTestId('rule-param-parent').getByRole('button', { name: /^Destination folder: / })
const conditionValue = (page: Page) => page.getByRole('button', { name: /^Condition value: / })

async function newRule(page: Page, name: string) {
    await openSettingsItem(page, 'Rules')
    await page.getByTestId('rule-new').click()
    await page.getByTestId('rule-name').fill(name)
    await page.getByRole('button', { name: /^Trigger: / }).click()
    await page.getByTestId('trigger-option-drive:file-added').click()
    await page.getByRole('button', { name: /^Field: / }).click()
}

async function addMove(page: Page) {
    await page.getByRole('button', { name: 'add action', exact: true }).click()
    await page.getByTestId('action-option-drive:move-to-folder').click()
}

async function pickFolder(page: Page, picker: ReturnType<typeof destination>, name: string) {
    await picker.click()
    await page.getByRole('textbox', { name: 'Search' }).fill(name)
    await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
    await expect(picker).toContainText(name)
}

test('a rule moves an uploaded file into a folder', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await makeFolder(page, 'Invoices')
    await expect(item(page, 'Invoices')).toBeVisible()

    await newRule(page, 'File the invoices')
    await page.getByTestId('condition-field-option-name').click()
    await page.getByRole('button', { name: /^Operator: / }).click()
    await page.getByRole('menuitem', { name: 'contains', exact: true }).click()
    await page.getByRole('textbox', { name: 'Condition value' }).fill('invoice')
    await addMove(page)
    await pickFolder(page, destination(page), 'Invoices')
    await page.getByTestId('rule-builder-save').click()
    await expect(page.getByTestId('rule-builder')).toHaveCount(0)

    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    await clickSidebarItem(page, 'My Files')
    await chooseFiles(page, [textFile('notes.txt'), textFile('invoice-7.txt')])
    await expect(item(page, 'notes.txt')).toBeVisible()
    // The rule takes the file out of My Files
    await expect(item(page, 'invoice-7.txt')).toHaveCount(0)
    await openItem(page, 'Invoices')
    await expect(item(page, 'invoice-7.txt')).toBeVisible()
    await expect(item(page, 'notes.txt')).toHaveCount(0)
})

test('a rule can watch a read-only folder, and its action cannot take it', async ({
    page,
    newMember,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    await openDriveAs(page, boss)
    await makeFolder(page, 'Locked')
    await openShare(page, 'Locked')
    await addAddress(page, member.email)
    await chooseRole(page, `Role for ${member.email}`, 'Viewer')
    await done(page)
    await signOut(page)

    await openDriveAs(page, member)
    await makeFolder(page, 'Inbox')
    await expect(item(page, 'Inbox')).toBeVisible()
    await newRule(page, 'From the locked folder')
    await page.getByTestId('condition-field-option-parent').click()
    await pickFolder(page, conditionValue(page), 'Locked')
    await addMove(page)
    await destination(page).click()
    const locked = page.getByRole('menuitem', { name: /^Locked/ })
    await expect(locked).toBeDisabled()
    await expect(locked).toContainText('You can only view this folder.')
    await expect(page.getByRole('menuitem', { name: /^Inbox/ })).toBeEnabled()
    await page.keyboard.press('Escape')
    await pickFolder(page, destination(page), 'Inbox')
    await page.getByTestId('rule-builder-save').click()
    await expect(page.getByTestId('rule-builder')).toHaveCount(0)
})

test('the picker does not list a folder inside a folder in the trash', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await makeFolder(page, 'Outer')
    await openItem(page, 'Outer')
    await makeFolder(page, 'Inner')
    await expect(item(page, 'Inner')).toBeVisible()
    await clickSidebarItem(page, 'My Files')
    await chooseAction(page, 'Outer', 'Move to trash')
    await expect(item(page, 'Outer')).toHaveCount(0)

    await newRule(page, 'Into the trash')
    await page.getByTestId('condition-field-option-name').click()
    await page.getByRole('textbox', { name: 'Condition value' }).fill('invoice')
    await addMove(page)
    await destination(page).click()
    await page.getByRole('textbox', { name: 'Search' }).fill('Inner')
    // The search is done before the count says anything
    await expect(page.getByText('No name has a word that starts with this text')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /^Inner/ })).toHaveCount(0)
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
