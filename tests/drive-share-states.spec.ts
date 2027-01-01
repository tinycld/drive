// States of the share dialog that the screen cannot make fast. The rows are seeded (`seed.ts`) as the test users
import { expect, setPackageAccess, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs, openItem, uploadButton } from './helpers'
import { folderRow, insert, write } from './seed'
import { dialog, done, openShare, personRow } from './share-steps'

const fileRow = (name: string, owner: string, parent: string | null = null) => ({
    name,
    owner,
    parent,
    is_folder: false,
})

test('a share of a folder that I cannot read says that it comes from above', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member, third] = [await newMember(), await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Loft', boss.id))
    const own = await insert(asBoss, 'drive/shares', {
        item: folder,
        user: member.id,
        role: 'editor',
    })
    await insert(asBoss, 'drive/shares', { item: folder, user: third.id, role: 'viewer' })
    const asMember = await signInOnDevice(server, member)
    await insert(asMember, 'drive/items', fileRow('kept.txt', member.id, folder))
    await write(asBoss, { op: 'delete', collection: 'drive/shares', id: own })

    await openDriveAs(page, member)
    await openShare(page, 'kept.txt')
    await expect(personRow(page, third.email)).toContainText('From a folder above')
})

test('the owner of the folder ends a share of a file of another person, and adds none', async ({
    page,
    newMember,
    server,
}) => {
    const [boss, member, third] = [await newMember(), await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const box = await insert(asBoss, 'drive/items', folderRow('Office box', boss.id))
    await insert(asBoss, 'drive/shares', { item: box, user: member.id, role: 'editor' })
    const asMember = await signInOnDevice(server, member)
    const file = await insert(asMember, 'drive/items', fileRow('theirs.txt', member.id, box))
    await insert(asMember, 'drive/shares', { item: file, user: third.id, role: 'viewer' })

    await openDriveAs(page, boss)
    await openItem(page, 'Office box')
    await openShare(page, 'theirs.txt')
    const row = personRow(page, third.email)
    await expect(row.getByRole('button', { name: `Change role of ${third.email}` })).toBeVisible()
    await expect(dialog(page).getByTestId('share-query')).toHaveCount(0)
    await expect(dialog(page).getByText('General access')).toHaveCount(0)
    await expect(dialog(page).getByRole('button', { name: 'Copy link' })).toHaveCount(0)
    await row.getByRole('button', { name: `Remove ${third.email}'s access` }).click()
    await expect(row).toHaveCount(0)
})

test('an owner with the level readonly can close a link and change nothing else', async ({
    page,
    newMember,
    server,
}) => {
    const member = await newMember()
    const asMember = await signInOnDevice(server, member)
    await insert(asMember, 'drive/items', fileRow('paper.txt', member.id))
    await openDriveAs(page, member)
    await openShare(page, 'paper.txt')
    await dialog(page).getByRole('button', { name: 'Restricted' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(1)
    await done(page)

    await setPackageAccess(server, member.id, 'drive', 'readonly')
    await expect(uploadButton(page)).toHaveCount(0)
    await openShare(page, 'paper.txt')
    await expect(dialog(page).getByRole('button', { name: 'Revoke' })).toBeVisible()
    await expect(dialog(page).getByRole('button', { name: /^Link expiry:/ })).toHaveCount(0)
    await expect(dialog(page).getByRole('button', { name: 'Link role' })).toHaveCount(0)
    await expect(dialog(page).getByTestId('share-query')).toHaveCount(0)
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)
})
