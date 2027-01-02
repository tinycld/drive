// The parts of drive that other packages show on their own pages. The page of `drivestub` uses each one

import type { Page } from '@playwright/test'
import { expect, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs, textFile } from './helpers'

const STUB = '/a/drivestub'
const toast = (page: Page, text: string) => page.getByText(text, { exact: true })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const documentOf = (page: Page) => page.getByTestId('stub-document')

/** The page of the stub with a new document. */
async function openDocument(page: Page) {
    // full load: the page of the stub has no link
    await page.goto(STUB)
    await press(page, 'New stub document')
    await expect(documentOf(page)).toContainText('Untitled.stub')
}

test('the panel with no file takes an upload', async ({ page, newMember }) => {
    await openDriveAs(page, await newMember())
    // full load: the page of the stub has no link
    await page.goto(STUB)
    await expect(page.getByRole('heading', { name: 'A fresh stub.' })).toBeVisible()

    const chooser = page.waitForEvent('filechooser')
    await press(page, 'Upload files')
    await (await chooser).setFiles(textFile('given.txt'))
    await expect(documentOf(page)).toContainText('given.txt')
})

test('a document has the share, the version, the history and the copy', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Share document')
    await expect(page.getByRole('dialog')).toContainText('People with access')
    await press(page, 'Done')

    await press(page, 'Save version')
    await expect(toast(page, 'Version saved')).toBeVisible()
    await expect(page.getByTestId('drive-version')).toHaveCount(1)

    const auto = page.getByRole('switch', { name: 'Automatic versions' })
    await expect(auto).not.toBeChecked()
    await auto.click()
    await expect(auto).toBeChecked()

    await press(page, 'Make a copy')
    await press(page, 'Copy here')
    await expect(documentOf(page)).toContainText('Copy of Untitled.stub')
})

test('a document becomes a template, and a template becomes a document', async ({
    page,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await openDocument(page)

    await press(page, 'Export as template')
    await press(page, 'Save template')
    await expect(toast(page, 'Template saved')).toBeVisible()
    await expect(documentOf(page)).toContainText('Untitled.stub')

    await press(page, 'From template')
    await press(page, 'Create from template: Untitled')
    await expect(documentOf(page)).toContainText('Untitled (1).stub')
})
