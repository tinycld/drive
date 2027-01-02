// A run of more than one part: "Stop", a part that fails, and no connection. Folders make the parts small: one call has
// at most 25 of them. The rows are seeded, and a held call shows the screen during the run
import type { Page } from '@playwright/test'
import {
    clickSidebarItem,
    expect,
    type NewMember,
    signInOnDevice,
    type TestServer,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseFolder, item, openDriveAs, openItem } from './helpers'
import { holdCalls } from './hold-calls'
import { type Device, fileOp, folderRow, insert, write } from './seed'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

const count = (page: Page, text: string) =>
    page.getByTestId('drive-selection-count').filter({ hasText: new RegExp(`^${text}$`) })
const bar = (page: Page) => page.getByTestId('drive-selection-bar')

/** 26 folders of `maker` in the folder `box`: two parts. */
async function fill(as: Device, maker: string, box: string) {
    const names = Array.from({ length: 26 }, (_, i) => `f${i + 10}`)
    const ids: string[] = []
    for (const name of names) {
        ids.push(await insert(as, 'drive/items', { ...folderRow(name, maker), parent: box }))
    }
    return ids
}

async function prepare(server: TestServer, member: NewMember) {
    const own = await signInOnDevice(server, member)
    await insert(own, 'drive/items', folderRow('Done', member.id))
    const box = await insert(own, 'drive/items', folderRow('Box', member.id))
    return { own, box }
}

async function moveAll(page: Page) {
    await item(page, 'f10').click()
    await page.keyboard.press(`${MOD}+a`)
    await expect(count(page, '26 selected')).toBeVisible()
    await bar(page).getByRole('button', { name: 'Move', exact: true }).click()
    await chooseFolder(page, 'Done', 'Move here')
}

test('"Stop" ends a move before its next part', async ({ page, newMember, server }) => {
    const member = await newMember()
    const { own, box } = await prepare(server, member)
    await fill(own, member.id, box)
    const calls = await holdCalls(page, 'drive.moveTree')
    await openDriveAs(page, member)
    await openItem(page, 'Box')

    await moveAll(page)
    await expect(page.getByTestId('tree-job')).toContainText('Moving 0 of 26')
    await expect.poll(calls.count).toBe(1)
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(page.getByTestId('tree-job')).toContainText('Stopping…')
    calls.release()

    await expect(page.getByText('25 of 26 moved. Not moved: f35.')).toBeVisible()
    await expect(page.getByTestId('tree-job')).toHaveCount(0)
    await expect(count(page, '1 selected')).toBeVisible()
})

test('a part that fails is named, and the parts before it stay moved', async ({
    page,
    newMember,
    server,
}) => {
    const [member, boss] = [await newMember(), await newMember()]
    const theirs = await signInOnDevice(server, boss)
    const box = await insert(theirs, 'drive/items', folderRow('Box', boss.id))
    const done = await insert(theirs, 'drive/items', folderRow('Done', boss.id))
    for (const shared of [box, done]) {
        await insert(theirs, 'drive/shares', { item: shared, user: member.id, role: 'editor' })
    }
    const folders = await fill(theirs, boss.id, box)
    const calls = await holdCalls(page, 'drive.moveTree')
    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Box')

    await moveAll(page)
    await expect.poll(calls.count).toBe(1)
    // The one folder of the second part goes away: its owner takes it out of the tree
    await write(theirs, {
        op: 'update',
        collection: 'drive/items',
        id: String(folders.at(-1)),
        set: { parent: null },
    })
    calls.release()

    await expect(
        page.getByText('25 of 26 moved. Not moved: f35. This file does not exist.')
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible()
})

test('a large selection needs a connection', async ({ page, context, newMember, server }) => {
    const member = await newMember()
    const { own } = await prepare(server, member)
    const names = Array.from({ length: 11 }, (_, i) => `n${i + 10}.txt`)
    await write(own, ...names.map(name => fileOp(name, member.id)))
    await openDriveAs(page, member)
    await item(page, 'n10.txt').click()
    await page.keyboard.press(`${MOD}+a`)
    await item(page, 'Done').click({ modifiers: [MOD] })
    await item(page, 'Box').click({ modifiers: [MOD] })
    await expect(count(page, '11 selected')).toBeVisible()
    // The button of the dialog of a move is disabled with no connection. This one is not
    await context.setOffline(true)
    await bar(page).getByRole('button', { name: 'Move to trash', exact: true }).click()

    await expect(page.getByText("Your change wasn't saved")).toBeVisible()
    await expect(count(page, '11 selected')).toBeVisible()
    await context.setOffline(false)
})
