// The page of the link of a folder: the list with its path, the preview, the downloads, and the answers of a link that
// is not open. The folder is content that the owner had before, and the owner makes its link in the share dialog
import type { Browser, Page } from '@playwright/test'
import {
    expect,
    type NewMember,
    PHONE,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { openDriveAs, filePreview as preview } from './helpers'
import { folderRow, insert } from './seed'
import { dialog, openShare } from './share-steps'
import { copyLink, newVisitor, PICTURE, savedNames, storedFile } from './visitor'

/** `Brochure` has `a.txt`, `photo.png` and `sub`, which has `b.txt`. */
async function brochure(server: TestServer, boss: NewMember) {
    const as = await signInOnDevice(server, boss)
    const owner = boss.id
    const folder = await insert(as, 'drive/items', folderRow('Brochure', owner))
    const sub = await insert(as, 'drive/items', folderRow('sub', owner, folder))
    const text = { mimeType: 'text/plain', owner }
    await storedFile(as, { ...text, name: 'a.txt', content: 'first words', parent: folder })
    await storedFile(as, { ...text, name: 'b.txt', content: 'second words', parent: sub })
    const picture = { name: 'photo.png', mimeType: 'image/png', content: PICTURE }
    const photo = await storedFile(as, { ...picture, owner, parent: folder })
    return { photo }
}

/** The owner makes the link, and a visitor with no account is ready to open it. */
async function shared(
    page: Page,
    browser: Browser,
    baseURL: string | undefined,
    server: TestServer,
    boss: NewMember,
    viewport?: typeof PHONE
) {
    const ids = await brochure(server, boss)
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'Brochure')
    return { url, ...ids, ...(await newVisitor(browser, baseURL, viewport)) }
}

const title = (page: Page, name: string) =>
    page.getByRole('heading', { name, level: 1, exact: true })
const row = (page: Page, name: string) => page.getByTestId(`share-item-${name}`)
const openFile = (page: Page, name: string) => row(page, name).getByRole('link').click()
const revoke = async (page: Page) => {
    await openShare(page, 'Brochure')
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)
}

const ADDRESSES = '**/api/drive/share/addresses'

const TOO_MANY = {
    status: 429,
    json: { error: { code: 'too_many_requests', message: 'Too many requests. Try again later.' } },
}

test('a preview with no address says why, and tries again', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    await guest.route(ADDRESSES, route => route.fulfill(TOO_MANY))
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await openFile(guest, 'a.txt')
    const why = preview(guest).getByRole('alert')
    await expect(why).toHaveText('Too many requests. Wait one minute and try again.')

    await guest.unroute(ADDRESSES)
    await guest.route(ADDRESSES, route => route.abort())
    await preview(guest).getByRole('button', { name: 'Try again' }).click()
    await expect(why).toHaveText('The server could not be reached.')

    await guest.unroute(ADDRESSES)
    await preview(guest).getByRole('button', { name: 'Try again' }).click()
    await expect(preview(guest).getByText('first words')).toBeVisible()
    await visitor.close()
})

test('a preview of a file that is gone says so', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // The answer of the server for a record that is not in the link
    await guest.route(ADDRESSES, route => route.fulfill({ json: [null] }))
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await openFile(guest, 'a.txt')
    await expect(preview(guest).getByRole('alert')).toHaveText(
        'This file is not in the folder any more.'
    )
    await visitor.close()
})

test('a preview of a link that closed says that it is closed', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(row(guest, 'a.txt')).toBeVisible()
    await revoke(page)
    await openFile(guest, 'a.txt')
    await expect(title(guest, 'Link not available')).toBeVisible()
    await expect(row(guest, 'a.txt')).toHaveCount(0)
    await expect(preview(guest)).toHaveCount(0)
    await visitor.close()
})

test('an open preview goes away at a press after the link closed', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await openFile(guest, 'a.txt')
    await expect(preview(guest).getByText('first words')).toBeVisible()
    await revoke(page)
    await preview(guest).getByRole('button', { name: 'Download', exact: true }).click()
    await expect(title(guest, 'Link not available')).toBeVisible()
    await expect(preview(guest)).toHaveCount(0)
    await visitor.close()
})

test('a broken picture is asked for one time more, and then is an icon', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    const asked: string[] = []
    guest.on('request', request => asked.push(new URL(request.url()).pathname))
    const countOf = (end: string) => asked.filter(path => path.endsWith(end)).length
    await guest.route('**/api/drive/share/thumb**', route => route.fulfill({ status: 404 }))
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect.poll(() => countOf('/share/children')).toBe(2)
    await expect(row(guest, 'photo.png')).toBeVisible()
    await expect(row(guest, 'photo.png').locator('img')).toHaveCount(0)
    const names = savedNames(guest)
    await guest.getByRole('button', { name: 'Download a.txt', exact: true }).click()
    await expect.poll(() => names).toEqual(['a.txt'])
    expect(countOf('/share/children')).toBe(2)
    expect(countOf('/share/thumb')).toBeLessThanOrEqual(2)
    await visitor.close()
})

test('the next page of a folder, and the address of a file on it', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // A page of the server has 500 items. This first one stops after `a.txt`
    await guest.route('**/api/drive/share/children**', async route => {
        if (new URL(route.request().url()).searchParams.has('after')) return route.continue()
        const response = await route.fetch()
        const list: { items: { name: string }[] } = await response.json()
        const items = list.items.filter(item => item.name === 'a.txt')
        await route.fulfill({
            response,
            json: { ...list, items, next: { name: 'b', id: '', isFolder: false } },
        })
    })
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(row(guest, 'a.txt')).toBeVisible()
    await expect(row(guest, 'photo.png')).toHaveCount(0)
    await guest.getByRole('button', { name: 'Show more' }).click()
    await expect(row(guest, 'photo.png')).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Show more' })).toHaveCount(0)

    // full load: a visitor opens the address of a preview
    await guest.goto(`${visitor.url}?file=${visitor.photo}`)
    await expect(preview(guest).getByRole('img', { name: 'photo.png' })).toBeVisible()

    // full load: a visitor opens an address of a file that the folder does not have
    await guest.goto(`${visitor.url}?file=nothing`)
    const why = preview(guest).getByRole('alert')
    await expect(why).toHaveText('This file is not in the folder any more.')

    // The list is read again at the return of the visitor, and fails
    await guest.unroute('**/api/drive/share/children**')
    await guest.route('**/api/drive/share/children**', route => route.abort())
    await guest.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await expect(why).toHaveText('The server could not be reached.')
    await guest.unroute('**/api/drive/share/children**')
    // The press reads the list again: with no next page, "load more" would ask nothing
    const read = guest.waitForRequest('**/api/drive/share/children**')
    await preview(guest).getByRole('button', { name: 'Try again' }).click()
    await read
    await expect(why).toHaveText('This file is not in the folder any more.')
    await visitor.close()
})

test('a folder that is not there has a heading, and a way back', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // full load: a visitor opens an address of a folder that the link does not have
    await guest.goto(`${visitor.url}?folder=nothing`)
    const heading = title(guest, 'This folder is not there any more.')
    await expect(heading).toBeFocused()
    await expect(guest).toHaveTitle(/Folder not found/)
    await guest.getByRole('link', { name: 'Open the shared folder' }).click()
    await expect(title(guest, 'Brochure')).toBeVisible()
    await visitor.close()
})

test('too many downloads have their text on the page', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    const message =
        'Too many downloads run at this time. Wait until one of them ends, then try again.'
    await guest.route('**/api/drive/share/download', route =>
        route.fulfill({ status: 429, json: { error: { code: 'too_many_downloads', message } } })
    )
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await guest.getByRole('button', { name: 'Download a.txt', exact: true }).click()
    await expect(guest.getByText(message)).toBeVisible()
    await visitor.close()
})

test('a visitor browses and downloads a shared folder', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const visitor = await shared(page, browser, baseURL, server, boss)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(title(guest, 'Brochure')).toBeVisible()
    await expect(row(guest, 'a.txt')).toBeVisible()
    await expect
        .poll(() =>
            row(guest, 'photo.png')
                .locator('img')
                .evaluate((image: HTMLImageElement) => image.naturalWidth)
        )
        .toBeGreaterThan(0)
    const names = savedNames(guest)
    await guest.getByRole('button', { name: 'Download a.txt', exact: true }).click()
    await expect.poll(() => names).toEqual(['a.txt'])

    await row(guest, 'sub').getByRole('link').click()
    await expect(title(guest, 'sub')).toBeVisible()
    await row(guest, 'b.txt').getByRole('link').click()
    await expect(preview(guest).getByText('second words')).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Save to Drive' })).toHaveCount(0)
    expect(visitor.problems).toEqual([])

    // The back of the browser closes the preview, then goes up
    await guest.goBack()
    await expect(preview(guest)).toHaveCount(0)
    await expect(title(guest, 'sub')).toBeVisible()
    await guest.getByRole('link', { name: 'Breadcrumb: Brochure' }).click()
    await expect(title(guest, 'Brochure')).toBeVisible()

    await guest.getByRole('button', { name: 'Download all', exact: true }).click()
    await expect.poll(() => names).toEqual(['a.txt', 'Brochure.zip'])
    expect(visitor.problems).toEqual([])
    await visitor.close()
})

test('a closed link of a folder lists nothing more', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(row(guest, 'a.txt')).toBeVisible()

    await openShare(page, 'Brochure')
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)

    await row(guest, 'sub').getByRole('link').click()
    await expect(title(guest, 'Link not available')).toBeVisible()
    await expect(row(guest, 'a.txt')).toHaveCount(0)
    await expect(guest.getByText('Brochure')).toHaveCount(0)
    await visitor.close()
})

test('a server that does not answer is not a link that is gone', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const visitor = await shared(page, browser, baseURL, server, await newMember())
    const guest = visitor.page
    await guest.route('**/api/drive/share/**', route => route.abort())
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(title(guest, 'Could not open this link')).toBeVisible()
    await expect(guest.getByText('The server could not be reached.')).toBeVisible()

    await guest.unroute('**/api/drive/share/**')
    await guest.getByRole('button', { name: 'Try again' }).click()
    await expect(title(guest, 'Brochure')).toBeVisible()
    await visitor.close()
})

test('the page of a folder on a phone', async ({ page, browser, baseURL, newMember, server }) => {
    const boss = await newMember()
    const visitor = await shared(page, browser, baseURL, server, boss, PHONE)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(visitor.url)
    await expect(title(guest, 'Brochure')).toBeVisible()
    await expect(
        guest.getByRole('button', { name: 'Download a.txt', exact: true })
    ).toBeInViewport()
    await expect(guest.getByRole('button', { name: 'Download all', exact: true })).toBeInViewport()
    await row(guest, 'a.txt').getByRole('link').click()
    await expect(preview(guest).getByText('first words')).toBeVisible()
    await guest.getByRole('button', { name: 'Close preview' }).click()
    await expect(preview(guest)).toHaveCount(0)
    expect(visitor.problems).toEqual([])
    await visitor.close()
})
