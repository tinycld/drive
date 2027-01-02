// The details of an item, beside the list or as a sheet, and the storage line of the sidebar

import type { Page } from '@playwright/test'
import { clickSidebarItem, expect, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { chooseAction, chooseFiles, item, openDriveAs, openItem, textFile } from './helpers'
import { folderRow, insert } from './seed'

const panel = (page: Page) => page.getByTestId('drive-detail-panel')
const closeButton = (page: Page) => page.getByRole('button', { name: 'Close details panel' })

test('a click on a file shows it beside the list, and the next click follows', async ({
    page,
    newMember,
}) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await chooseFiles(page, [textFile('one.txt', 10), textFile('two.csv', 2000)])

    await item(page, 'one.txt').click()
    await expect(panel(page).getByText('text/plain')).toBeVisible()
    await expect(panel(page).getByText('Private to you')).toBeVisible()
    const panelBox = await panel(page).boundingBox()
    const rowBox = await item(page, 'one.txt').boundingBox()
    expect(panelBox && rowBox && panelBox.x >= rowBox.x + rowBox.width - 1).toBe(true)

    // The panel is not modal
    await item(page, 'two.csv').click()
    await expect(panel(page).getByText('two.csv')).toBeVisible()
    await expect(closeButton(page)).toHaveCount(1)
    await closeButton(page).click()
    await expect(closeButton(page)).toHaveCount(0)
})

test('the panel of a folder has the menu of the item, and a narrow window closes it by the backdrop', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Papers', member.id))
    await openDriveAs(page, member)

    await chooseAction(page, 'Papers', 'Info')
    await panel(page).getByRole('button', { name: 'More actions for Papers' }).click()
    await expect(page.getByRole('menuitem', { name: 'Rename', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await closeButton(page).click()

    await page.setViewportSize({ width: 900, height: 720 })
    await chooseAction(page, 'Papers', 'Info')
    await expect(closeButton(page)).toBeVisible()
    await page.mouse.click(10, 200)
    await expect(closeButton(page)).toHaveCount(0)
})

test('an item in the trash shows where it was', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    const outer = await insert(own, 'drive/items', folderRow('Attic', member.id))
    await insert(own, 'drive/items', folderRow('Box', member.id, outer))
    await openDriveAs(page, member)
    await openItem(page, 'Attic')
    await chooseAction(page, 'Box', 'Move to trash')

    await clickSidebarItem(page, 'Trash')
    await chooseAction(page, 'Box', 'Info')
    await expect(panel(page).getByText('Original location')).toBeVisible()
    await expect(panel(page).getByText('My Files / Attic')).toBeVisible()
    await expect(panel(page).getByText('Deleted', { exact: true })).toBeVisible()
})

test('the sidebar says how much the person stores', async ({ page, newMember }) => {
    const member = await newMember()
    await openDriveAs(page, member)
    await chooseFiles(page, [textFile('big.txt', 3_000_000)])
    await expect(page.getByTestId('drive-storage')).toHaveText(/^0\.00 GB( of \d+ GB)? used$/)
})

test.describe('on a phone', () => {
    test('the details are a sheet from below', async ({ page, newMember, server }) => {
        const member = await newMember()
        const own = await signInOnDevice(server, member)
        await insert(own, 'drive/items', folderRow('Pocket', member.id))
        await openDriveAs(page, member)
        await page.setViewportSize(PHONE)

        await chooseAction(page, 'Pocket', 'Info')
        await expect(panel(page).getByText('Private to you')).toBeVisible()
        const box = await panel(page).boundingBox()
        expect(box?.width).toBe(PHONE.width)
        expect(box?.y).toBeGreaterThan(0)
        await closeButton(page).click()
        await expect(closeButton(page)).toHaveCount(0)
    })
})
