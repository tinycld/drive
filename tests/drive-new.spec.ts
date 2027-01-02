// The documents that other packages can make: the entries of the menu "New". `drivestub` gives one kind

import type { Page } from '@playwright/test'
import { expect, login, ownerOf, setPackageAccess, test } from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openDriveAs } from './helpers'
import { insert } from './seed'

const newMenu = (page: Page) => page.getByRole('button', { name: 'New', exact: true })
const entry = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

test('the New menu makes a document of a package, and its app opens it', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await newMenu(page).click()
    await entry(page, 'New stub').click()

    await expect(page.getByText('The stub opened Untitled.stub')).toBeVisible()
    await expect(item(page, 'Untitled.stub')).toBeVisible()
})

test('a template of a package makes a new document', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    await newMenu(page).click()
    await expect(entry(page, 'New stub')).toBeVisible()
    // With no template there is no entry. The marker comes when the load ends with none
    await expect(page.getByTestId('drive-templates-none')).toBeAttached()
    await expect(entry(page, 'New stub from template')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await chooseFiles(page, [
        {
            name: 'letter.tmpl.stub',
            mimeType: 'application/x-drivestub',
            buffer: Buffer.from('words of the template'),
        },
    ])
    await expect(item(page, 'letter.tmpl.stub')).toBeVisible()

    await newMenu(page).click()
    await entry(page, 'New stub from template').click()
    const template = page.getByRole('button', { name: 'Create from template: letter' })
    await expect(template).toContainText('Mine')
    await template.click()

    await expect(page.getByText('The stub opened letter.stub')).toBeVisible()
    await expect(item(page, 'letter.stub')).toBeVisible()
})

test('a person with no access to a package has no entry of it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    await setPackageAccess(server, member.id, 'drivestub', 'none')
    await openDriveAs(page, member)

    // Each mounted sidebar has the marker, and the store is one
    await expect(page.getByTestId('drive-peers-known').first()).toBeAttached()
    await newMenu(page).click()
    await expect(entry(page, 'New folder')).toBeVisible()
    await expect(entry(page, 'New stub')).toHaveCount(0)
})

// The choice to turn an app off is one for the whole server, so the test has a server of its own
test('a package that the owner turned off has no entry, also for the owner', async ({
    page,
    startSecondServer,
}) => {
    const second = await startSecondServer()
    await insert(await ownerOf(second), 'core/hidden_apps', { package: 'drivestub' })
    await login(page, { startAt: `${second.url}/a/drive`, landed: heading(page, 'My Files') })

    await expect(page.getByTestId('drive-peers-known').first()).toBeAttached()
    await newMenu(page).click()
    await expect(entry(page, 'New folder')).toBeVisible()
    await expect(entry(page, 'New stub')).toHaveCount(0)
})
