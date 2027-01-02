// The links of an item, as its owner handles them. The page of a visitor comes with the public route, so no test here
// opens an address
import { expect, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs } from './helpers'
import { folderRow, insert } from './seed'
import { chooseRole, dialog, done, openShare, personRow } from './share-steps'

test('the owner of a folder makes a link, copies it and sets its end', async ({
    page,
    context,
    newMember,
    server,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/items', folderRow('Brochure', boss.id))
    await openDriveAs(page, boss)
    await openShare(page, 'Brochure')

    await dialog(page).getByRole('button', { name: 'Restricted' }).click()
    await expect(dialog(page).getByText('Anyone with the link')).toBeVisible()
    const expiry = dialog(page).getByRole('button', { name: /^Link expiry:/ })
    await expect(expiry).toHaveText('Never expires')
    await expect(dialog(page).getByTestId('share-link-usage')).toHaveText(
        '0 downloads · Not opened yet'
    )
    // A link of a folder can only view
    await expect(dialog(page).getByRole('button', { name: 'Link role' })).toHaveCount(0)

    await expiry.click()
    await page.getByRole('menuitem', { name: 'In 7 days', exact: true }).click()
    await expect(expiry).toHaveText(/^Expires /)

    await dialog(page).getByRole('button', { name: 'Copy public link' }).click()
    await expect(dialog(page).getByText('Copied!').first()).toBeVisible()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    expect(url).toMatch(/\/p\/drive\/share\/[^/]{20,}$/)

    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(
        dialog(page).getByText('A closed link does not work. Make a new one.')
    ).toBeVisible()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)
})

test('a link of a file can let its visitor comment', async ({ page, newMember, server }) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await insert(asBoss, 'drive/items', { name: 'poem.txt', owner: boss.id, is_folder: false })
    await openDriveAs(page, boss)
    await openShare(page, 'poem.txt')
    await dialog(page).getByRole('button', { name: 'Restricted' }).click()
    await chooseRole(page, 'Link role', 'Commentor')
    await done(page)

    await openShare(page, 'poem.txt')
    await expect(dialog(page).getByRole('button', { name: 'Link role' })).toContainText('Commentor')
})

// The two dialogs are one over the other, and a phone shows them in another way
for (const [screen, viewport] of [
    ['a desktop', null],
    ['a phone', PHONE],
] as const) {
    test(`lowering a share warns when an open link gives more, on ${screen}`, async ({
        page,
        newMember,
        server,
    }) => {
        const [boss, member] = [await newMember(), await newMember()]
        const asBoss = await signInOnDevice(server, boss)
        const file = await insert(asBoss, 'drive/items', {
            name: 'draft.txt',
            owner: boss.id,
            is_folder: false,
        })
        await insert(asBoss, 'drive/shares', { item: file, user: member.id, role: 'editor' })
        await openDriveAs(page, boss)
        if (viewport) await page.setViewportSize(viewport)
        await openShare(page, 'draft.txt')
        await dialog(page).getByRole('button', { name: 'Restricted' }).click()
        await chooseRole(page, 'Link role', 'Editor')

        await chooseRole(page, `Change role of ${member.email}`, 'Viewer')
        const warning = page.getByTestId('link-warning')
        await expect(warning).toContainText(
            'The link still gives Editor to anybody who has it. Close the link or lower its role.'
        )
        // Nothing is saved before the answer
        await expect(personRow(page, member.email)).toContainText('Editor')
        await warning.getByRole('button', { name: 'Link settings' }).click()
        await chooseRole(page, 'Link role', 'Viewer', warning)
        await warning.getByRole('button', { name: 'Save', exact: true }).click()
        await expect(warning).toHaveCount(0)
        await expect(personRow(page, member.email)).toContainText('Viewer')
    })
}
