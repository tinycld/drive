// The share dialog: people, groups and the shares of a folder above. The shares and folders that are not the subject
// are seeded (`seed.ts`)
import {
    clickSidebarItem,
    expect,
    newUserId,
    ownerOf,
    signInOnDevice,
    signOut,
    test,
} from '@tinycld/core/e2e-helpers'
import { chooseAction, item, openDriveAs, openItem } from './helpers'

import { folderRow, insert } from './seed'
import { addAddress, chooseRole, dialog, done, openShare, personRow } from './share-steps'

test('the owner adds a person, changes the role and removes the share', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/items', folderRow('Plans', boss.id))

    await openDriveAs(page, boss)
    await openShare(page, 'Plans')
    await addAddress(page, member.email)
    await chooseRole(page, `Role for ${member.email}`, 'Commentor')
    await done(page)

    await openShare(page, 'Plans')
    await expect(personRow(page, member.email)).toContainText('Commentor')
    await chooseRole(page, `Change role of ${member.email}`, 'Editor')
    await expect(personRow(page, member.email)).toContainText('Editor')
    await personRow(page, member.email)
        .getByRole('button', { name: /access$/ })
        .click()
    await expect(personRow(page, member.email)).toHaveCount(0)
})

test('a person who gets a file by the dialog sees it and who shared it, with no share action', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/items', folderRow('Handover', boss.id))

    await openDriveAs(page, boss)
    await openShare(page, 'Handover')
    await addAddress(page, member.email)
    await done(page)
    await signOut(page)

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await chooseAction(page, 'Handover', 'Info')
    await expect(page.getByTestId('drive-detail-panel')).toContainText('Shared by')

    await item(page, 'Handover').getByRole('button', { name: 'More actions for Handover' }).click()
    const leave = page.getByRole('menuitem', { name: 'Remove from my files', exact: true })
    // The menu is there, with no share action
    await expect(leave).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Share', exact: true })).toHaveCount(0)
    await leave.click()
    await expect(
        page.getByText(
            'You lose your access to Handover. Only its owner can share it with you again.'
        )
    ).toBeVisible()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(item(page, 'Handover')).toHaveCount(0)
})

test('a person who has access is not offered, and the typed address is an error', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Shelf', boss.id))
    await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role: 'viewer' })

    await openDriveAs(page, boss)
    await openShare(page, 'Shelf')
    await expect(personRow(page, member.email)).toBeVisible()
    for (const email of [member.email, boss.email]) {
        await dialog(page).getByTestId('share-query').fill(email)
        await expect(
            dialog(page).getByRole('button', { name: `Add ${email}`, exact: true })
        ).toHaveCount(0)
        await dialog(page).getByRole('button', { name: 'Done', exact: true }).click()
        await expect(
            dialog(page).getByText('New User has access already. Change the role in the list.')
        ).toBeVisible()
    }
})

test('an address with no account gets a link of its own', async ({ page, newMember, server }) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/items', folderRow('Outside', boss.id))

    await openDriveAs(page, boss)
    await openShare(page, 'Outside')
    await dialog(page).getByTestId('share-query').fill('not an address')
    await dialog(page).getByRole('button', { name: 'Done', exact: true }).click()
    await expect(
        dialog(page).getByText('Enter an email address, or choose a person from the list')
    ).toBeVisible()
    await addAddress(page, `guest-${newUserId()}@example.org`)
    await done(page)

    await openShare(page, 'Outside')
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(1)
})

test('a share of a folder above shows its folder and no control', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const outer = await insert(asBoss, 'drive/items', folderRow('Season', boss.id))
    await insert(asBoss, 'drive/items', folderRow('Week', boss.id, outer))
    await insert(asBoss, 'drive/shares', { item: outer, user: member.id, role: 'viewer' })

    await openDriveAs(page, boss)
    await openItem(page, 'Season')
    await openShare(page, 'Week')
    await expect(personRow(page, member.email)).toContainText('From Season')
    await expect(personRow(page, member.email).getByRole('button')).toHaveCount(0)
})

test('the owner shares a folder with a group, and its member sees the file in it', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const asManager = await ownerOf(server)
    const name = `Crew ${newUserId()}`
    const group = await insert(asManager, 'user_groups', { name })
    await insert(asManager, 'group_members', { group_id: group, user: member.id })
    const folder = await insert(asBoss, 'drive/items', folderRow('Kit', boss.id))
    await insert(asBoss, 'drive/items', {
        name: 'kit.txt',
        owner: boss.id,
        parent: folder,
        is_folder: false,
    })

    await openDriveAs(page, boss)
    await openShare(page, 'Kit')
    await dialog(page).getByRole('button', { name: 'Add group' }).click()
    await page.getByTestId('group-picker-role-viewer').click()
    await page.getByTestId(`group-picker-row-${group}`).getByRole('button', { name: 'Add' }).click()
    await expect(page.getByTestId('group-share-section').getByText(name)).toBeVisible()
    await done(page)
    await signOut(page)

    await openDriveAs(page, member)
    await clickSidebarItem(page, 'Shared with me')
    await openItem(page, 'Kit')
    await expect(item(page, 'kit.txt')).toBeVisible()
})
