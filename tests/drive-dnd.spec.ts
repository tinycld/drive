// The drag of items with the mouse. The rows are seeded (`seed.ts`). Each drag goes in small steps, as a mouse does
import type { Locator, Page } from '@playwright/test'
import { clickSidebarItem, expect, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { heading, item, openDriveAs, openItem } from './helpers'
import { fileOp, folderRow, insert, write } from './seed'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const preview = (page: Page) => page.getByTestId('drive-drag-preview')
const receiving = (page: Page) => page.getByTestId('drop-target-receiving')

async function boxOf(target: Locator) {
    const box = await target.boundingBox()
    if (!box) throw new Error('the element has no box')
    return box
}

/** Presses on the source and moves until the preview shows. Gives the point of the press. */
async function startDrag(page: Page, source: Locator, offset = { x: 30, y: 20 }) {
    const box = await boxOf(source)
    const press = { x: box.x + offset.x, y: box.y + offset.y }
    await page.mouse.move(press.x, press.y)
    await page.mouse.down()
    await page.mouse.move(press.x + 20, press.y + 20, { steps: 4 })
    await expect(preview(page)).toBeVisible()
    return press
}

/** Moves the drag over the target, until the target says that it takes it. */
async function over(page: Page, target: Locator) {
    const box = await boxOf(target)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
    await expect(receiving(page)).toHaveCount(1)
}

async function drop(page: Page, source: Locator, target: Locator) {
    await startDrag(page, source)
    await over(page, target)
    await page.mouse.up()
    await expect(preview(page)).toHaveCount(0)
}

const myFiles = (page: Page) => page.getByRole('button', { name: 'My Files', exact: true }).first()

test('a drag moves a card into a folder, and a row back to My Files in the sidebar', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Attic', member.id))
    await write(own, fileOp('lamp.txt', member.id))
    await openDriveAs(page, member)
    await page.getByTestId('drive-view-grid').click()

    await drop(page, item(page, 'lamp.txt'), item(page, 'Attic'))
    await expect(item(page, 'lamp.txt')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(item(page, 'lamp.txt')).toBeVisible()
    await drop(page, item(page, 'lamp.txt'), item(page, 'Attic'))
    await expect(item(page, 'lamp.txt')).toHaveCount(0)

    await openItem(page, 'Attic')
    await page.getByTestId('drive-view-list').click()
    await drop(page, item(page, 'lamp.txt'), myFiles(page))
    await expect(item(page, 'lamp.txt')).toHaveCount(0)
    await clickSidebarItem(page, 'My Files')
    await expect(item(page, 'lamp.txt')).toBeVisible()
})

test('a drag of a selection moves all its items, and a folder does not take itself', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Crate', member.id))
    await insert(own, 'drive/items', folderRow('Sack', member.id))
    await write(own, fileOp('apple.txt', member.id))
    await openDriveAs(page, member)
    await item(page, 'Sack').click({ modifiers: [MOD] })
    await item(page, 'apple.txt').click({ modifiers: [MOD] })

    // Over an item of the drag, no folder takes it
    await startDrag(page, item(page, 'apple.txt'))
    await expect(preview(page)).toContainText('2')
    const sack = await boxOf(item(page, 'Sack'))
    await page.mouse.move(sack.x + 40, sack.y + sack.height / 2, { steps: 8 })
    await expect(receiving(page)).toHaveCount(0)
    await over(page, item(page, 'Crate'))
    await page.mouse.up()

    await expect(item(page, 'apple.txt')).toHaveCount(0)
    await expect(item(page, 'Sack')).toHaveCount(0)
    await openItem(page, 'Crate')
    await expect(item(page, 'apple.txt')).toBeVisible()
    await expect(item(page, 'Sack')).toBeVisible()
})

test('a move that the server refuses puts the row back and shows why', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const theirs = await insert(asBoss, 'drive/items', folderRow('Theirs', boss.id))
    await insert(asBoss, 'drive/shares', { item: theirs, user: member.id, role: 'editor' })
    await write(asBoss, fileOp('stays.txt', boss.id, theirs))
    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Theirs')

    // No item of another person goes into the own files
    await drop(page, item(page, 'stays.txt'), myFiles(page))
    await expect(
        page.getByText('You can move this file only to a folder of the same owner.')
    ).toBeVisible()
    await expect(item(page, 'stays.txt')).toBeVisible()
})

test('a refused move of several items puts them all back', async ({ page, newMember, server }) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const theirs = await insert(asBoss, 'drive/items', folderRow('Theirs too', boss.id))
    await insert(asBoss, 'drive/shares', { item: theirs, user: member.id, role: 'editor' })
    await write(asBoss, fileOp('a.txt', boss.id, theirs), fileOp('b.txt', boss.id, theirs))
    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Theirs too')

    await item(page, 'a.txt').click()
    await item(page, 'b.txt').click({ modifiers: [MOD] })
    await drop(page, item(page, 'a.txt'), myFiles(page))
    await expect(
        page.getByText('You can move this file only to a folder of the same owner.')
    ).toBeVisible()
    await expect(item(page, 'a.txt')).toBeVisible()
    await expect(item(page, 'b.txt')).toBeVisible()
})

test('a file that the person cannot change does not drag', async ({ page, newMember, server }) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const look = await insert(asBoss, 'drive/items', folderRow('Look only', boss.id))
    await insert(asBoss, 'drive/shares', { item: look, user: member.id, role: 'viewer' })
    await write(asBoss, fileOp('fixed.txt', boss.id, look))
    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Look only')

    const box = await boxOf(item(page, 'fixed.txt'))
    await page.mouse.move(box.x + 30, box.y + 20)
    await page.mouse.down()
    await page.mouse.move(box.x + 80, box.y + 70, { steps: 8 })
    await page.mouse.up()
    // The move of the pointer drew no copy of the row, and the row is where it was
    await expect(preview(page)).toHaveCount(0)
    await expect(item(page, 'fixed.txt')).toBeVisible()
})

test('a card of a phone drags into a folder', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Pocket', member.id))
    await write(own, fileOp('coin.txt', member.id))
    await openDriveAs(page, member)
    await page.getByTestId('drive-view-grid').click()
    await page.setViewportSize(PHONE)
    // The page draws the layout of a phone a moment later. Until then the cards are at their wide places, partly
    // outside the screen, and a press at such a place goes to nothing
    await expect(item(page, 'coin.txt')).toBeInViewport({ ratio: 1 })
    await expect(item(page, 'Pocket')).toBeInViewport({ ratio: 1 })

    // `drop` waits until the folder is marked
    await drop(page, item(page, 'coin.txt'), item(page, 'Pocket'))
    await expect(item(page, 'coin.txt')).toHaveCount(0)
    // With no sidebar on the screen, the message says where the file went
    await expect(page.getByText('“coin.txt” moved to “Pocket”.')).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(item(page, 'coin.txt')).toBeVisible()

    await drop(page, item(page, 'coin.txt'), item(page, 'Pocket'))
    await expect(item(page, 'coin.txt')).toHaveCount(0)
    await openItem(page, 'Pocket')
    await expect(item(page, 'coin.txt')).toBeVisible()
})

test('the preview is a copy of the row or the card, and stays where it was pressed', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await write(own, fileOp('hippo.txt', member.id))
    await openDriveAs(page, member)

    for (const view of ['grid', 'list']) {
        await page.getByTestId(`drive-view-${view}`).click()
        const source = item(page, 'hippo.txt')
        const size = await boxOf(source)
        const offset = { x: 30, y: 20 }
        const press = await startDrag(page, source, offset)
        const pointer = { x: press.x + 120, y: press.y + 90 }
        await page.mouse.move(pointer.x, pointer.y)
        await expect(preview(page)).toContainText('hippo.txt')
        await expect
            .poll(async () => {
                const box = await boxOf(preview(page))
                return [
                    pointer.x - box.x - offset.x,
                    pointer.y - box.y - offset.y,
                    box.width - size.width,
                    box.height - size.height,
                ].every(difference => Math.abs(difference) <= 2)
            })
            .toBe(true)
        await page.mouse.move(press.x, press.y)
        await page.mouse.up()
        await expect(preview(page)).toHaveCount(0)
    }
})

test('a drag held at the top edge scrolls up to a folder and drops into it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Top shelf', member.id))
    const names = Array.from({ length: 60 }, (_, at) => `f${String(at).padStart(2, '0')}.txt`)
    await write(own, ...names.map(name => fileOp(name, member.id)))
    await openDriveAs(page, member)
    await expect(item(page, 'f00.txt')).toBeVisible()

    // The list scrolls to its end, so the folder is out of sight
    await item(page, 'f05.txt').hover()
    await page.mouse.wheel(0, 5000)
    const last = item(page, 'f59.txt')
    await expect(last).toBeInViewport()
    await startDrag(page, last)
    const zone = await boxOf(page.getByTestId('drive-list').filter({ visible: true }))
    await page.mouse.move(zone.x + 100, zone.y + 12, { steps: 8 })
    const folder = item(page, 'Top shelf')
    await expect(folder).toBeInViewport({ ratio: 1 })
    await over(page, folder)
    await page.mouse.up()

    await expect(preview(page)).toHaveCount(0)
    await openItem(page, 'Top shelf')
    await expect(item(page, 'f59.txt')).toBeVisible()
})

test('a drag of an item and a drop of files from the computer do not take each other', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Vault', member.id))
    await write(own, fileOp('coin.txt', member.id))
    await openDriveAs(page, member)
    const zoneText = page.getByText('Drop files to upload')

    await startDrag(page, item(page, 'coin.txt'))
    await over(page, item(page, 'Vault'))
    await expect(zoneText).toHaveCount(0)
    // Out again, so nothing moves
    const box = await boxOf(item(page, 'coin.txt'))
    await page.mouse.move(box.x + 30, box.y + 20, { steps: 8 })
    await page.mouse.up()
    await expect(heading(page, 'My Files')).toBeVisible()
    await expect(item(page, 'coin.txt')).toBeVisible()

    const files = await page.evaluateHandle(() => {
        const transfer = new DataTransfer()
        transfer.items.add(new File(['x'], 'outside.txt', { type: 'text/plain' }))
        return transfer
    })
    const zone = page.getByTestId('drive-drop-zone').filter({ visible: true })
    await zone.dispatchEvent('dragover', { dataTransfer: files })
    await expect(zoneText).toBeVisible()
    await expect(preview(page)).toHaveCount(0)
    await zone.dispatchEvent('drop', { dataTransfer: files })
    await expect(item(page, 'outside.txt')).toBeVisible()
    await expect(item(page, 'coin.txt')).toBeVisible()
})
