// A visitor of a link, and the content that the owner shares with them
import type { Browser, Page } from '@playwright/test'
import { expect } from '@tinycld/core/e2e-helpers'
import { type Device, insert } from './seed'
import { chooseRole, dialog, done, openShare } from './share-steps'

/** A browser of its own, with no account. `problems` has each failed request and each error of the browser log. */
export async function newVisitor(
    browser: Browser,
    baseURL: string | undefined,
    viewport?: { width: number; height: number }
) {
    const context = await browser.newContext({ baseURL, viewport })
    const page = await context.newPage()
    const problems: string[] = []
    page.on('pageerror', error => problems.push(`error: ${error.message}`))
    page.on('console', message => {
        if (message.type() === 'error') problems.push(`console: ${message.text()}`)
    })
    page.on('response', response => {
        const path = new URL(response.url()).pathname
        if (response.status() >= 400) problems.push(`${response.status()} ${path}`)
    })
    return { page, context, problems, close: () => context.close() }
}

/** The owner makes the link of an item in the share dialog, on their own page, and gets its address. */
export async function copyLink(page: Page, name: string, role?: 'Commentor' | 'Editor') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openShare(page, name)
    await dialog(page).getByRole('button', { name: 'Restricted' }).click()
    await expect(dialog(page).getByText('Anyone with the link')).toBeVisible()
    if (role) await chooseRole(page, 'Link role', role)
    await dialog(page).getByRole('button', { name: 'Copy public link' }).click()
    await expect(dialog(page).getByText('Copied!').first()).toBeVisible()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    await done(page)
    return url
}

interface SharedContent {
    name: string
    mimeType: string
    content: string | Buffer
    owner: string
    parent?: string | null
}

/** A file with content that the owner had before: the upload screens are not what a spec of a link tests. */
export async function storedFile(
    as: Device,
    { name, mimeType, content, owner, parent = null }: SharedContent
) {
    const bytes = Buffer.from(content)
    // raw write: the row needs the id of a stored file, and an upload through the screens is not what these specs test
    const response = await as.fetch('/api/files', {
        method: 'POST',
        headers: { 'content-type': mimeType, 'x-file-name': name },
        body: new Uint8Array(bytes),
    })
    if (!response.ok) throw new Error(`the file was not stored: ${await response.text()}`)
    const { id } = (await response.json()) as { id: string }
    const row = { name, owner, parent, is_folder: false, mime_type: mimeType }
    return insert(as, 'drive/items', { ...row, file: id, size: bytes.length })
}

/** One white point. */
export const PICTURE = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
)

/** The names of the files that the browser saves. A download of a link can start in a new tab, which closes again. */
export function savedNames(page: Page): string[] {
    const names: string[] = []
    const keep = (download: { suggestedFilename: () => string }) =>
        names.push(download.suggestedFilename())
    page.on('download', keep)
    page.context().on('page', tab => tab.on('download', keep))
    return names
}
