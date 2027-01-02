// The header of a folder on a phone. The shares and the long names are API writes: no screen of this spec makes them

import type { Locator, Page } from '@playwright/test'
import {
    expect,
    loginAs,
    type NewMember,
    navigateToPackage,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { heading, item, openDriveAs, openItem, submitName } from './helpers'
import { folderRow, insert } from './seed'

const LONG = 'Quarterly planning documents of the northern region'
const SIZES = [
    { width: 390, height: 844 },
    { width: 360, height: 780 },
]

const header = (page: Page) => page.getByTestId('drive-header').filter({ visible: true })
const inHeader = (page: Page, name: string) =>
    header(page).getByRole('button', { name, exact: true })
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

/** Two rows, and each control is a whole touch place in the screen. */
async function fits(page: Page, controls: Locator[]) {
    await expect(heading(page, LONG)).toBeInViewport({ ratio: 1 })
    const search = page.getByTestId('drive-search-input').filter({ visible: true })
    await expect(search).toBeInViewport({ ratio: 1 })
    const box = await header(page).boundingBox()
    // A row of touch places, a row of the search, and the space around them
    expect(box?.height).toBeLessThanOrEqual(120)
    for (const control of controls) {
        await expect(control).toBeInViewport({ ratio: 1 })
        const size = await control.boundingBox()
        expect(size?.width).toBeGreaterThanOrEqual(44)
        expect(size?.height).toBeGreaterThanOrEqual(44)
    }
}

async function folderOf(server: TestServer, owner: NewMember) {
    const session = await signInOnDevice(server, owner)
    const folder = await insert(session, 'drive/items', folderRow(LONG, owner.id))
    return { session, folder }
}

// A phone has a finger: a control then has a larger touch place
test.use({ hasTouch: true })

// A finger that rests on a button of a card or a row does one thing there, not the press and the menu
test('a long press on a button of a card does one thing', async ({ page, newMember, server }) => {
    const member = await newMember()
    await folderOf(server, member)
    await openDriveAs(page, member)
    await page.setViewportSize(SIZES[0])
    const card = item(page, LONG)
    const star = card.getByRole('button', { name: `Star ${LONG}`, exact: true })
    const starred = card.getByRole('button', { name: `Unstar ${LONG}`, exact: true })
    const menu = menuItem(page, 'Rename')

    await expect(star).toBeInViewport({ ratio: 1 })
    const touch = await page.context().newCDPSession(page)
    const box = await star.boundingBox()
    // The release of a long press: the gesture of the browser, not events that the page gets
    await touch.send('Input.synthesizeTapGesture', {
        x: Number(box?.x) + Number(box?.width) / 2,
        y: Number(box?.y) + Number(box?.height) / 2,
        duration: 900,
        gestureSourceType: 'touch',
    })

    await expect(starred.or(menu).first()).toBeVisible()
    // A press that starred the item and a menu would show both
    await expect.poll(async () => (await starred.count()) + (await menu.count())).toBe(1)
})

for (const viewport of SIZES) {
    test(`the header of an own folder at ${viewport.width} takes two rows`, async ({
        page,
        newMember,
        server,
    }) => {
        const member = await newMember()
        await folderOf(server, member)
        // The rail that leads to drive is of a wide window
        await openDriveAs(page, member)
        await page.setViewportSize(viewport)
        await openItem(page, LONG)

        const more = inHeader(page, 'Folder options')
        await fits(page, [
            inHeader(page, 'Open sidebar'),
            inHeader(page, 'Go up'),
            inHeader(page, 'Upload'),
            more,
        ])

        await more.click()
        await menuItem(page, 'New folder').click()
        await submitName(page, 'Inside', 'Create')
        await expect(item(page, 'Inside')).toBeVisible()

        await more.click()
        await page.getByRole('menuitemcheckbox', { name: 'Grid view', exact: true }).click()
        await page.keyboard.press('Escape')
        // A card of the grid takes half of the width, a row all of it
        await expect
            .poll(async () => (await item(page, 'Inside').boundingBox())?.width)
            .toBeLessThan(viewport.width * 0.6)

        await more.click()
        await menuItem(page, 'Rename folder').click()
        await submitName(page, 'Plans', 'Rename')
        await expect(heading(page, 'Plans')).toBeVisible()
    })

    test(`the header of a folder of a guest at ${viewport.width} takes two rows`, async ({
        page,
        newMember,
        server,
    }) => {
        const boss = await newMember()
        const guest = await newMember('guest')
        const { session, folder } = await folderOf(server, boss)
        await insert(session, 'drive/shares', { item: folder, user: guest.id, role: 'viewer' })
        await loginAs(page, guest.email, guest.password)
        await navigateToPackage(page, 'drive', { waitFor: heading(page, 'Shared with me') })
        await page.setViewportSize(viewport)
        await openItem(page, LONG)

        const more = inHeader(page, 'Folder options')
        await fits(page, [inHeader(page, 'Open sidebar'), inHeader(page, 'Go up'), more])
        await expect(inHeader(page, 'Upload')).toHaveCount(0)
        await more.click()
        await expect(menuItem(page, 'Help')).toBeVisible()
        await expect(menuItem(page, 'New folder')).toHaveCount(0)
        await expect(menuItem(page, 'Rename folder')).toHaveCount(0)
    })
}
