// The address of the file server (WebDAV) in the settings
import type { Page } from '@playwright/test'
import {
    expect,
    loginAs,
    openSettings,
    openSettingsItem,
    PHONE,
    setPackageAccess,
    settingsLink,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, item, openDriveAs, textFile } from './helpers'

const address = (page: Page) => page.getByTestId('drive-file-server-address')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const addressOf = (page: Page, userId: string) =>
    `${new URL(page.url()).origin}/dav/files/${userId}/drive/`
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

test('the address of the settings opens the files of the person', async ({
    page,
    context,
    newMember,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const member = await newMember()
    await openDriveAs(page, member)
    await chooseFiles(page, [textFile('Seen by a file client.txt')])
    await expect(item(page, 'Seen by a file client.txt')).toBeVisible()

    await openSettingsItem(page, 'File server', 'drive')
    await expect(address(page)).toHaveText(addressOf(page, member.id))
    await button(page, 'Copy address').click()
    await expect(button(page, 'Copied')).toBeVisible()
    expect(await clipboard(page)).toBe(addressOf(page, member.id))
    // The words go back, so a second copy shows that it was made
    await expect(button(page, 'Copy address')).toBeVisible()

    // A read, as a file client makes it
    const login = Buffer.from(`${member.email}:${member.password}`).toString('base64')
    const read = await fetch(`${await clipboard(page)}Seen%20by%20a%20file%20client.txt`, {
        headers: { Authorization: `Basic ${login}` },
    })
    expect(read.status).toBe(200)
    expect(await read.text()).toBe('a'.repeat(10))

    await button(page, 'How to connect').click()
    await expect(page.getByRole('heading', { name: 'The address', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: 'App passwords', exact: true }).click()
    await expect(page.getByTestId('app-password-create')).toBeVisible()
})

test('a phone shows the whole address and copies it', async ({ page, context, newMember }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const member = await newMember()
    await page.setViewportSize(PHONE)
    await loginAs(page, member.email, member.password)
    await openSettingsItem(page, 'File server', 'drive')

    await expect(address(page)).toHaveText(addressOf(page, member.id))
    await expect(address(page)).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Copy address')).toBeInViewport({ ratio: 1 })
    await button(page, 'Copy address').click()
    await expect(button(page, 'Copied')).toBeVisible()
})

test('a guest has no setting of the file server', async ({ page, newMember }) => {
    const guest = await newMember('guest')
    await loginAs(page, guest.email, guest.password)
    await openSettings(page)
    await expect(page.getByTestId('settings-role-loading')).toHaveCount(0)
    await expect(settingsLink(page, 'File server', 'drive')).toHaveCount(0)
})

test('a person with no access to drive gets no address', async ({ page, newMember, server }) => {
    const member = await newMember()
    await setPackageAccess(server, member.id, 'drive', 'none')
    await loginAs(page, member.email, member.password)
    await openSettings(page)
    await expect(page.getByTestId('settings-role-loading')).toHaveCount(0)
    await expect(settingsLink(page, 'File server', 'drive')).toHaveCount(0)

    // full load: this person has no link to the screen
    await page.goto('/a/settings/drive/account-file-server')
    await expect(page.getByRole('heading', { name: 'File server', exact: true })).toBeVisible()
    await expect(address(page)).toHaveCount(0)
})
