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
import { openDriveAs } from './helpers'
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
    await storedFile(as, { ...picture, owner, parent: folder })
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
    await brochure(server, boss)
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'Brochure')
    return { url, ...(await newVisitor(browser, baseURL, viewport)) }
}

const title = (page: Page, name: string) =>
    page.getByRole('heading', { name, level: 1, exact: true })
const row = (page: Page, name: string) => page.getByTestId(`share-item-${name}`)
const preview = (page: Page) => page.getByTestId('file-preview-modal')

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
