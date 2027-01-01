// The steps of the screens of drive, for the specs of this package
import type { Page } from '@playwright/test'
import { expect } from '@tinycld/core/e2e-helpers'

export const heading = (page: Page, name: string) =>
    page.getByRole('heading', { name, exact: true })

/** The row or card of an item, on the page that shows. A page behind it stays mounted. */
export const item = (page: Page, name: string) =>
    page.getByTestId(`drive-item-${name}`).filter({ visible: true })

export async function openItem(page: Page, name: string) {
    await item(page, name).click()
    await expect(heading(page, name)).toBeVisible()
}

/** The names of the items, in the order of the screen. */
export const shownNames = (page: Page) =>
    page
        .locator('[data-testid^="drive-item-"]')
        .filter({ visible: true })
        .evaluateAll(rows => rows.map(row => row.getAttribute('data-testid')?.slice(11)))

export const uploadButton = (page: Page) =>
    page.getByRole('button', { name: 'Upload', exact: true }).filter({ visible: true })

export interface FileToUpload {
    name: string
    mimeType: string
    buffer: Buffer
}

export const textFile = (name: string, length = 10): FileToUpload => ({
    name,
    mimeType: 'text/plain',
    buffer: Buffer.alloc(length, 'a'),
})

/** Chooses files in the dialog of the button "Upload". A string is the path of a file. */
export async function chooseFiles(page: Page, files: FileToUpload[] | string) {
    const chooser = page.waitForEvent('filechooser')
    await uploadButton(page).click()
    await (await chooser).setFiles(files)
}
