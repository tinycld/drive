// The steps of the share dialog, for the specs of this package
import type { Locator, Page } from '@playwright/test'
import { expect } from '@tinycld/core/e2e-helpers'
import { chooseAction } from './helpers'

export const dialog = (page: Page) => page.getByTestId('share-dialog')

export async function openShare(page: Page, name: string) {
    await chooseAction(page, name, 'Share')
    await expect(dialog(page)).toBeVisible()
}

export async function done(page: Page) {
    await dialog(page).getByRole('button', { name: 'Done', exact: true }).click()
    await expect(dialog(page)).toHaveCount(0)
}

export const personRow = (page: Page, email: string) =>
    dialog(page).getByTestId(`share-row-${email}`)

export async function addAddress(page: Page, email: string) {
    await dialog(page).getByTestId('share-query').fill(email)
    await dialog(page)
        .getByRole('button', { name: `Add ${email}`, exact: true })
        .click()
}

/** `within` is the dialog that has the button, when two of them are open. */
export async function chooseRole(page: Page, button: string, role: string, within?: Locator) {
    await (within ?? page).getByRole('button', { name: button }).click()
    await page.getByRole('menuitem', { name: role, exact: true }).click()
}
