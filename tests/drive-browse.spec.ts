import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    login,
    loginAs,
    navigateToPackage,
    signInAsCollaborator,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openItem, shownNames, textFile } from './helpers'

async function openDrive(page: Page) {
    await login(page)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    // The view is a setting of the user, so a test before this one can have left the grid
    await page.getByTestId('drive-view-list').click()
}

const crumb = (page: Page, name: string) =>
    page.getByRole('button', { name: `Breadcrumb: ${name}`, exact: true }).filter({ visible: true })

test('a click opens a folder in the list and in the grid, and the breadcrumb goes back', async ({
    page,
}) => {
    await openDrive(page)
    await openItem(page, 'Projects')
    await openItem(page, 'Engineering')
    await expect(item(page, 'System Diagram.png')).toBeVisible()
    await crumb(page, 'Projects').click()
    await expect(heading(page, 'Projects')).toBeVisible()
    await crumb(page, 'My Files').click()
    await expect(heading(page, 'My Files')).toBeVisible()

    await page.getByTestId('drive-view-grid').click()
    await openItem(page, 'Projects')
    await expect(item(page, 'Marketing')).toBeVisible()
    await page.getByTestId('drive-view-list').click()
})

test('a column of the list sorts the files', async ({ page, newMember }) => {
    const member = await newMember()
    await loginAs(page, member.email, member.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    await chooseFiles(page, [textFile('apple.txt', 3000), textFile('banana.txt', 10)])
    await expect.poll(() => shownNames(page)).toEqual(['apple.txt', 'banana.txt'])

    await page.getByRole('button', { name: 'Sort by File size' }).click()
    await expect.poll(() => shownNames(page)).toEqual(['banana.txt', 'apple.txt'])
    await page.getByRole('button', { name: 'Sort by Name' }).click()
    await expect.poll(() => shownNames(page)).toEqual(['apple.txt', 'banana.txt'])
    await page.getByRole('button', { name: 'Sort by Name' }).click()
    await expect.poll(() => shownNames(page)).toEqual(['banana.txt', 'apple.txt'])
})

test('each section of the sidebar has its heading and its items', async ({ page }) => {
    await openDrive(page)
    const sections = [
        ['Shared with me', undefined],
        ['Recent', undefined],
        ['Starred', 'Welcome.pdf'],
        ['Trash', 'Draft Agenda.txt'],
        ['My Files', 'Projects'],
        ['Recent', undefined],
    ] as const
    for (const [section, shown] of sections) {
        await clickSidebarItem(page, section)
        await expect(heading(page, section)).toBeVisible()
        if (shown) await expect(item(page, shown)).toBeVisible()
    }
})

test('the search finds a file of a folder', async ({ page }) => {
    await openDrive(page)
    await page.getByTestId('drive-search-input').fill('Architecture')
    await expect(item(page, 'Architecture Overview.docx')).toBeVisible()
    // A found row has the date of its item
    await expect(page.getByText('Invalid Date')).toHaveCount(0)
    await page.getByTestId('drive-search-input').fill('zzzzqqq')
    await expect(page.getByText('No results for "zzzzqqq"')).toBeVisible()
})

test('the back button of the browser walks up nested folders', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await openDrive(page)
    await openItem(page, 'Projects')
    await openItem(page, 'Engineering')
    await openItem(page, 'API Documentation')
    await page.goBack()
    await expect(heading(page, 'Engineering')).toBeVisible()
    await page.goBack()
    await expect(heading(page, 'Projects')).toBeVisible()
    await page.goBack()
    await expect(heading(page, 'My Files')).toBeVisible()
    expect(errors.filter(message => message.includes('split'))).toEqual([])
})

test('a load of an address of drive gives the app and not a refusal', async ({ page }) => {
    await openDrive(page)
    const home = new URL(page.url()).pathname
    for (const [path, title] of [
        [home, 'My Files'],
        [`${home}/recent`, 'Recent'],
    ]) {
        // full load: the server must give the app at this address
        const response = await page.goto(path)
        expect(response?.status()).not.toBe(401)
        await expect(heading(page, title)).toBeVisible()
    }
    // `/drive` is also the mount of the file protocol. A browser that opens it gets the app (the server answers WebDAV
    // there only to other methods and to Basic), and a file client gets the protocol. No page sends a Basic header
    const client = await page.request.get('/drive', {
        headers: { authorization: `Basic ${Buffer.from('nobody:wrong').toString('base64')}` },
    })
    expect(client.status()).toBe(401)
})

test('an address of a folder that is gone shows a way back', async ({ page }) => {
    await openDrive(page)
    // full load: an address that a person keeps or gets from another person
    await page.goto(`${new URL(page.url()).pathname}/folder/nofolder0000000`)
    await expect(page.getByText('This folder does not exist, or you cannot open it.')).toBeVisible()
    await page.getByText('Go to My Files').click()
    await expect(heading(page, 'My Files')).toBeVisible()
})

test('a folder of another person shows its files, and a new one with no reload', async ({
    page,
}) => {
    await openDrive(page)
    await openItem(page, 'Design Reviews')
    await expect(item(page, 'Homepage Review.pdf')).toBeVisible()

    const other = await signInAsCollaborator(page)
    await navigateToPackage(other.page, 'drive', { waitFor: heading(other.page, 'My Files') })
    await clickSidebarItem(other.page, 'Shared with me')
    await openItem(other.page, 'Design Reviews')
    await expect(item(other.page, 'Homepage Review.pdf')).toBeVisible()

    const name = `live-${Date.now()}.txt`
    await chooseFiles(other.page, [textFile(name)])
    await expect(item(page, name)).toBeVisible()
    await other.close()
})
