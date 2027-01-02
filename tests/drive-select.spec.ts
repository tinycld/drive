// The selection of a wide window: clicks, the box, the keys and the bar of the actions. The rows are seeded (`seed.ts`)
import type { Locator, Page } from '@playwright/test'
import { clickSidebarItem, expect, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { chooseFolder, heading, item, openDriveAs, openItem, submitName } from './helpers'
import { fileOp, folderRow, insert, write } from './seed'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

const count = (page: Page, text: string) =>
    page.getByTestId('drive-selection-count').filter({ hasText: new RegExp(`^${text}$`) })
const bar = (page: Page) => page.getByTestId('drive-selection-bar')
const action = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true })
const isSelected = (row: Locator) => expect(row).toHaveAttribute('aria-selected', 'true')
const isNotSelected = (row: Locator) => expect(row).not.toHaveAttribute('aria-selected', 'true')

test('a click selects, ⌘-click extends the selection and ⇧-click takes a range', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await write(own, ...['a.txt', 'b.txt', 'c.txt', 'd.txt'].map(n => fileOp(n, member.id)))
    await openDriveAs(page, member)
    const row = (name: string) => item(page, name)

    await row('a.txt').click()
    await isSelected(row('a.txt'))
    await expect(count(page, '1 selected')).toBeVisible()

    await row('c.txt').click({ modifiers: [MOD] })
    await expect(count(page, '2 selected')).toBeVisible()
    await isNotSelected(row('b.txt'))

    await row('b.txt').click()
    await expect(count(page, '1 selected')).toBeVisible()
    await isNotSelected(row('a.txt'))

    await row('d.txt').click({ modifiers: ['Shift'] })
    await expect(count(page, '3 selected')).toBeVisible()
    await isSelected(row('c.txt'))

    await action(page, 'Clear selection').click()
    await expect(bar(page)).toHaveCount(0)
})

test('one click selects a folder, and a double click opens it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Shed', member.id))
    await openDriveAs(page, member)

    await item(page, 'Shed').click()
    await isSelected(item(page, 'Shed'))
    await expect(heading(page, 'My Files')).toBeVisible()

    await openItem(page, 'Shed')
    // The selection is of one page
    await expect(bar(page)).toHaveCount(0)
})

test('a box drawn from empty space selects the items under it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await write(own, fileOp('left.txt', member.id), fileOp('right.txt', member.id))
    await openDriveAs(page, member)
    await page.getByTestId('drive-view-grid').click()

    const left = await item(page, 'left.txt').boundingBox()
    const right = await item(page, 'right.txt').boundingBox()
    if (!left || !right) throw new Error('a card has no box')
    // Below the cards there is empty space
    const start = { x: right.x + right.width + 20, y: right.y + right.height + 40 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(left.x + 10, left.y + 10, { steps: 10 })
    await expect(page.getByTestId('drive-marquee')).toBeVisible()
    await expect(count(page, '2 selected')).toBeVisible()
    // A busy machine draws late, so a frame of the box can come after the release. The pointer is near the top edge,
    // where the box asks for a frame again and again
    await page.evaluate(() => {
        const draw = window.requestAnimationFrame.bind(window)
        window.requestAnimationFrame = frame => window.setTimeout(() => draw(frame), 300)
    })
    const nextFrame = () =>
        page.evaluate(() => new Promise<number>(done => window.requestAnimationFrame(done)))
    await nextFrame()
    await page.mouse.up()
    await expect(page.getByTestId('drive-marquee')).toHaveCount(0)
    await expect(count(page, '2 selected')).toBeVisible()

    // A click on empty space ends the selection, and no late frame of the box brings it back
    await page.mouse.click(start.x, start.y)
    await nextFrame()
    await expect(bar(page)).toHaveCount(0)
    await expect(page.getByTestId('drive-marquee')).toHaveCount(0)
})

test('the keys select, rename and delete', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Albums', member.id))
    await write(own, fileOp('first.txt', member.id), fileOp('second.txt', member.id))
    await openDriveAs(page, member)
    await expect(item(page, 'second.txt')).toBeVisible()

    // Folders are first
    await page.keyboard.press('j')
    await page.keyboard.press('j')
    await page.keyboard.press('x')
    await isSelected(item(page, 'first.txt'))
    await page.keyboard.press('k')
    await page.keyboard.press('x')
    await expect(count(page, '2 selected')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bar(page)).toHaveCount(0)

    await page.keyboard.press(`${MOD}+a`)
    await expect(count(page, '3 selected')).toBeVisible()
    await page.keyboard.press('Escape')

    await item(page, 'first.txt').click()
    await page.keyboard.press('F2')
    await submitName(page, 'renamed.txt', 'Rename')
    await expect(item(page, 'renamed.txt')).toBeVisible()

    await item(page, 'renamed.txt').click()
    await page.keyboard.press('Delete')
    await expect(item(page, 'renamed.txt')).toHaveCount(0)
    await expect(item(page, 'second.txt')).toBeVisible()

    // A key in a field types
    await item(page, 'second.txt').click()
    await page.getByTestId('drive-search-input').click()
    await page.keyboard.press('Backspace')
    await page.keyboard.type('second')
    await expect(item(page, 'second.txt')).toBeVisible()

    await page.getByTestId('drive-search-input').fill('')
    await page.getByTestId('drive-search-input').blur()
    await page.keyboard.press('Escape')
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await expect(heading(page, 'Albums')).toBeVisible()
})

test('the row that the keys choose has the focus, and Enter opens it', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('First', member.id))
    await insert(own, 'drive/items', folderRow('Second', member.id))
    await openDriveAs(page, member)
    await expect(item(page, 'Second')).toBeVisible()

    await page.keyboard.press('j')
    await expect(item(page, 'First')).toBeFocused()
    await page.keyboard.press('j')
    await expect(item(page, 'Second')).toBeFocused()
    await page.keyboard.press('x')
    await expect(page.getByRole('status').filter({ hasText: /^1 selected$/ })).toHaveCount(1)
    await expect(item(page, 'Second')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(heading(page, 'Second')).toBeVisible()
})

test('the actions of a selection move, trash, restore and delete all items', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Bin', member.id))
    await write(own, fileOp('one.txt', member.id), fileOp('two.txt', member.id))
    await openDriveAs(page, member)
    const both = async () => {
        await item(page, 'one.txt').click()
        await item(page, 'two.txt').click({ modifiers: [MOD] })
        await expect(count(page, '2 selected')).toBeVisible()
    }

    await item(page, 'one.txt').click()
    await expect(action(page, 'Rename')).toBeVisible()
    await expect(action(page, 'Share')).toBeVisible()
    await both()
    await expect(action(page, 'Rename')).toHaveCount(0)
    await expect(action(page, 'Share')).toHaveCount(0)

    await action(page, 'Move').click()
    await chooseFolder(page, 'Bin', 'Move here')
    await expect(item(page, 'one.txt')).toHaveCount(0)
    await expect(item(page, 'two.txt')).toHaveCount(0)
    await expect(bar(page)).toHaveCount(0)

    await openItem(page, 'Bin')
    await both()
    await action(page, 'Move to trash').click()
    await expect(item(page, 'one.txt')).toHaveCount(0)
    await expect(item(page, 'two.txt')).toHaveCount(0)

    await clickSidebarItem(page, 'Trash')
    await both()
    await action(page, 'Restore').click()
    await expect(item(page, 'one.txt')).toHaveCount(0)
    await expect(item(page, 'two.txt')).toHaveCount(0)

    await clickSidebarItem(page, 'My Files')
    await openItem(page, 'Bin')
    await both()
    await action(page, 'Move to trash').click()
    await clickSidebarItem(page, 'Trash')
    await both()
    await action(page, 'Delete permanently').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click()
    await expect(item(page, 'one.txt')).toHaveCount(0)
    await expect(item(page, 'two.txt')).toHaveCount(0)
})

test('an action that one item does not permit does not show', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const look = await insert(asBoss, 'drive/items', folderRow('Look box', boss.id))
    await insert(asBoss, 'drive/shares', { item: look, user: member.id, role: 'viewer' })
    const edit = await insert(asBoss, 'drive/items', folderRow('Edit box', boss.id))
    await insert(asBoss, 'drive/shares', { item: edit, user: member.id, role: 'editor' })
    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')

    await item(page, 'Edit box').click()
    await expect(action(page, 'Move to trash')).toBeVisible()
    await expect(action(page, 'Remove from my files')).toBeVisible()
    await expect(action(page, 'Share')).toHaveCount(0)

    await item(page, 'Look box').click({ modifiers: [MOD] })
    await expect(count(page, '2 selected')).toBeVisible()
    await expect(action(page, 'Move to trash')).toHaveCount(0)
    await expect(action(page, 'Move')).toHaveCount(0)

    await action(page, 'Remove from my files').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
    await expect(item(page, 'Edit box')).toHaveCount(0)
    await expect(item(page, 'Look box')).toHaveCount(0)
})

test('an action of the ⋯ menu does not also click the row', async ({ page, newMember, server }) => {
    const member = await newMember()
    const own = await signInOnDevice(server, member)
    await write(own, fileOp('first.txt', member.id), fileOp('second.txt', member.id))
    await openDriveAs(page, member)
    await item(page, 'first.txt').click({ modifiers: [MOD] })
    await item(page, 'second.txt').click({ modifiers: [MOD] })
    await expect(count(page, '2 selected')).toBeVisible()

    const more = item(page, 'second.txt').getByRole('button', {
        name: 'More actions for second.txt',
    })
    await more.click()
    await page.getByRole('menuitem', { name: 'Add star', exact: true }).click()
    await expect(page.getByRole('menuitem')).toHaveCount(0)
    await expect(count(page, '2 selected')).toBeVisible()
})
