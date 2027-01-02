// The steps of the screens of drive, for the specs of this package
import type { Page } from '@playwright/test'
import { expect, loginAs, navigateToPackage } from '@tinycld/core/e2e-helpers'

export const heading = (page: Page, name: string) =>
    page.getByRole('heading', { name, exact: true })

/** Also that of the page of a link. */
export const filePreview = (page: Page) => page.getByTestId('file-preview-modal')

/** The row or card of an item, on the page that shows. A page behind it stays mounted. */
export const item = (page: Page, name: string) =>
    page.getByTestId(`drive-item-${name}`).filter({ visible: true })

/** A wide window opens with a double click: one click selects. A phone opens with one press. */
export async function openItem(page: Page, name: string) {
    const isPhone = (page.viewportSize()?.width ?? 0) < 768
    if (isPhone) await item(page, name).click()
    else await item(page, name).dblclick()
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

/** Signs the person in and opens My Files. */
export async function openDriveAs(page: Page, person: { email: string; password: string }) {
    await loginAs(page, person.email, person.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
}

/** Opens the menu of a row with its button, and chooses an action. */
export async function chooseAction(page: Page, name: string, action: string) {
    await item(page, name)
        .getByRole('button', { name: `More actions for ${name}` })
        .click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
}

export async function makeFolder(page: Page, name: string) {
    await page.getByRole('button', { name: 'New folder', exact: true }).click()
    await submitName(page, name, 'Create')
}

/** Ends with the dialog gone: one that closes still takes the keys, and the next shortcut would not work. */
export async function submitName(page: Page, name: string, button: string) {
    const input = page.getByTestId('drive-name-prompt-input')
    await input.fill(name)
    // The bar of a selection can have a button of the same name
    await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click()
    await expect(input).toHaveCount(0)
}

/** Chooses a folder in the dialog of a move, a copy or a restore. */
export async function chooseFolder(page: Page, folder: string, confirm: string) {
    const dialog = page.getByTestId('choose-folder-dialog')
    await dialog.getByRole('button', { name: folder, exact: true }).click()
    await dialog.getByRole('button', { name: confirm }).click()
}

/** Drops files and folders of the disk on the list, as a person does from the computer. */
export async function dropPaths(page: Page, paths: string[]) {
    const box = await page.getByTestId('drive-drop-zone').filter({ visible: true }).boundingBox()
    if (!box) throw new Error('the drop zone does not show')
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const data = { items: [], files: paths, dragOperationsMask: 1 }
    const session = await page.context().newCDPSession(page)
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
        await session.send('Input.dispatchDragEvent', { type, ...at, data })
    }
}
