// A link of a file with no content, alone and in a folder. The items are rows that the owner had before: no screen makes a
// file with no content
import type { Page } from '@playwright/test'
import { expect, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs } from './helpers'
import { folderRow, insert } from './seed'
import { copyLink, newVisitor, storedFile } from './visitor'

const NO_CONTENT = 'This file has no content yet.'
const emptyFile = (owner: string, parent: string | null = null) => ({
    name: 'empty.txt',
    owner,
    parent,
    is_folder: false,
    mime_type: 'text/plain',
})

const noDownload = (page: Page) => expect(page.getByRole('button', { name: /^Download/ }))

test('a link of a file with no content shows its name, and no download', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    await insert(await signInOnDevice(server, boss), 'drive/items', emptyFile(boss.id))
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'empty.txt')
    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page

    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await expect(guest.getByRole('heading', { name: 'empty.txt', level: 1 })).toBeVisible()
    await expect(guest.getByText(NO_CONTENT)).toBeVisible()
    await noDownload(guest).toHaveCount(0)
    expect(visitor.problems).toEqual([])
    await visitor.close()
})

for (const [screen, viewport] of [
    ['a desktop', undefined],
    ['a phone', PHONE],
] as const) {
    test(`a folder link says which file has no content, on ${screen}`, async ({
        page,
        browser,
        baseURL,
        newMember,
        server,
    }) => {
        const boss = await newMember()
        const asBoss = await signInOnDevice(server, boss)
        const folder = await insert(asBoss, 'drive/items', folderRow('Drafts', boss.id))
        await insert(asBoss, 'drive/items', emptyFile(boss.id, folder))
        const text = { mimeType: 'text/plain', content: 'words', owner: boss.id, parent: folder }
        await storedFile(asBoss, { ...text, name: 'before.txt' })
        await storedFile(asBoss, { ...text, name: 'last.txt' })
        await openDriveAs(page, boss)
        const url = await copyLink(page, 'Drafts')
        const visitor = await newVisitor(browser, baseURL, viewport)
        const guest = visitor.page

        // full load: a visitor opens the address of the link
        await guest.goto(url)
        const row = guest.getByTestId('share-item-empty.txt')
        await expect(row).toBeVisible()
        await expect(row.getByRole('button')).toHaveCount(0)
        await row.getByRole('link').click()
        const preview = guest.getByTestId('file-preview-modal')
        await expect(preview).toContainText(NO_CONTENT)
        await expect(preview.getByRole('button', { name: /^Download/ })).toHaveCount(0)
        // A person who steps through the folder goes past this file, with the buttons and with the keys
        await preview.getByRole('button', { name: 'Previous file' }).click()
        await expect(preview.getByRole('button', { name: /^Download/ })).toBeVisible()
        await preview.getByRole('button', { name: 'Next file' }).click()
        await expect(preview).toContainText(NO_CONTENT)
        await guest.keyboard.press('ArrowRight')
        await expect(preview).toContainText('last.txt')
        await expect(preview).not.toContainText(NO_CONTENT)
        await guest.keyboard.press('ArrowLeft')
        await expect(preview).toContainText(NO_CONTENT)
        expect(visitor.problems).toEqual([])
        await visitor.close()
    })
}
