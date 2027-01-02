// The links of an item, as its owner handles them, and the page that a visitor of the link of one file gets. The editor
// of `drivestub` shows on the link of its documents
import { expect, loginAs, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { chooseFiles, filePreview, heading, item, openDriveAs, textFile } from './helpers'
import { folderRow, insert } from './seed'
import { chooseRole, dialog, done, openShare, personRow } from './share-steps'
import { copyLink, newVisitor, savedNames, storedFile } from './visitor'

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

test('a visitor opens a file, reads it and downloads it', async ({
    page,
    browser,
    baseURL,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('words.txt', 12)])
    await expect(item(page, 'words.txt')).toBeVisible()
    const url = await copyLink(page, 'words.txt')
    const token = url.split('/').at(-1) ?? ''

    const visitor = await newVisitor(browser, baseURL)
    // full load: a visitor opens the address of the link
    const document = await visitor.page.goto(url)
    // The address has the token, so no request may tell it to another site
    expect(document?.headers()['referrer-policy']).toBe('no-referrer')
    await expect(
        visitor.page.getByRole('heading', { name: 'words.txt', level: 1, exact: true })
    ).toBeVisible()
    await expect(visitor.page.getByText('aaaaaaaaaaaa')).toBeVisible()
    await expect(visitor.page).toHaveTitle(/words\.txt/)
    expect(await visitor.page.title()).not.toContain(token)
    // With nobody signed in, nothing needs a user
    for (const name of ['Save to Drive', 'Sign in with your email']) {
        await expect(visitor.page.getByRole('button', { name })).toHaveCount(0)
    }
    expect(visitor.problems).toEqual([])

    const names = savedNames(visitor.page)
    await visitor.page.getByRole('button', { name: 'Download words.txt' }).click()
    await expect.poll(() => names).toEqual(['words.txt'])
    await visitor.close()
})

test('a closed link shows that it ended and loads nothing more', async ({
    page,
    browser,
    baseURL,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('short.txt', 12)])
    await expect(item(page, 'short.txt')).toBeVisible()
    const url = await copyLink(page, 'short.txt')

    const visitor = await newVisitor(browser, baseURL)
    // full load: a visitor opens the address of the link
    await visitor.page.goto(url)
    await expect(visitor.page.getByText('aaaaaaaaaaaa')).toBeVisible()

    await openShare(page, 'short.txt')
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)

    const requests: string[] = []
    visitor.page.on('request', request => requests.push(new URL(request.url()).pathname))
    await visitor.page.reload()
    await expect(
        visitor.page.getByRole('heading', { name: 'Link not available', exact: true })
    ).toBeVisible()
    await expect(
        visitor.page.getByText('This link is not open now. Ask the person who sent it.')
    ).toBeVisible()
    await expect(visitor.page.getByText('short.txt')).toHaveCount(0)
    const more = requests.filter(path => /\/share\/(file|download|addresses|children)/.test(path))
    expect(more).toEqual([])
    await visitor.close()
})

// The editor of `drivestub` names the visitor and the role
test('the same visitor keeps the same name, and a new role shows after a reload', async ({
    page,
    browser,
    baseURL,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [
        { name: 'plan.stub', mimeType: 'application/x-drivestub', buffer: Buffer.from('plan') },
    ])
    await expect(item(page, 'plan.stub')).toBeVisible()
    const url = await copyLink(page, 'plan.stub')

    const visitor = await newVisitor(browser, baseURL)
    // full load: a visitor opens the address of the link
    await visitor.page.goto(url)
    const editor = visitor.page.getByTestId('stub-share-editor')
    await expect(editor).toContainText('plan.stub')
    await expect(editor).toContainText('Role: viewer')
    const name = visitor.page.getByTestId('stub-share-name')
    await expect(name).not.toHaveText('')
    const first = (await name.textContent()) ?? ''
    await visitor.page.reload()
    await expect(name).toHaveText(first)

    await openShare(page, 'plan.stub')
    await chooseRole(page, 'Link role', 'Commentor')
    await expect(dialog(page).getByRole('button', { name: 'Link role' })).toContainText('Commentor')
    await visitor.page.reload()
    await expect(editor).toContainText('Role: commentor')
    await expect(name).toHaveText(first)
    await visitor.close()
})

test('a member with an own right lands in the app, and a member with none stays on the page', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const [boss, member, stranger] = [await newMember(), await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const file = await storedFile(asBoss, {
        name: 'team.txt',
        mimeType: 'text/plain',
        content: 'for the team',
        owner: boss.id,
    })
    await insert(asBoss, 'drive/shares', { item: file, user: member.id, role: 'viewer' })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'team.txt')

    // A guest with an own right has no app to go to, so the page keeps both
    const guest = await newMember('guest')
    await insert(asBoss, 'drive/shares', { item: file, user: guest.id, role: 'viewer' })
    for (const person of [stranger, guest]) {
        const other = await newVisitor(browser, baseURL)
        await loginAs(other.page, person.email, person.password)
        // Only the page of the link: the sign-in asks the server with no session first
        other.problems.length = 0
        // full load: a person opens the address of the link
        await other.page.goto(url)
        await expect(other.page.getByText('for the team')).toBeVisible()
        // the address is the subject: the page of the link does not send this person to the app
        await expect(other.page).toHaveURL(url)
        await expect(other.page.getByRole('button', { name: 'Save to Drive' })).toHaveCount(0)
        expect(other.problems).toEqual([])
        await other.close()
    }

    const own = await newVisitor(browser, baseURL)
    await loginAs(own.page, member.email, member.password)
    // full load: a person opens the address of the link
    await own.page.goto(url)
    await expect(filePreview(own.page)).toContainText('team.txt')
    // the address is the subject: a person with an own right goes from the link to the file in the app
    await expect(own.page).toHaveURL(/\/drive\/shared\?.*preview=1/)
    await own.close()
})

test('a member with an own right lands in the folder of the address', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow('Shelf', boss.id))
    const sub = await insert(asBoss, 'drive/items', folderRow('Drawer', boss.id, folder))
    await insert(asBoss, 'drive/shares', { item: folder, user: member.id, role: 'viewer' })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'Shelf')

    // The address of a folder of a device has it in the path, that of a browser in the query
    for (const address of [`${url}/folder/${sub}`, `${url}?folder=${sub}`]) {
        const own = await newVisitor(browser, baseURL)
        await loginAs(own.page, member.email, member.password)
        // full load: a person opens the address of the folder of the link
        await own.page.goto(address)
        await expect(heading(own.page, 'Drawer')).toBeVisible()
        // the address is the subject: the person is in the folder in the app
        await expect(own.page).toHaveURL(new RegExp(`/drive/folder/${sub}$`))
        await own.close()
    }
})

test('a signed-in person sees that a link is closed', async ({
    page,
    browser,
    baseURL,
    newMember,
}) => {
    const stranger = await newMember()
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('closed.txt', 12)])
    await expect(item(page, 'closed.txt')).toBeVisible()
    const url = await copyLink(page, 'closed.txt')
    await openShare(page, 'closed.txt')
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)

    const visitor = await newVisitor(browser, baseURL)
    await loginAs(visitor.page, stranger.email, stranger.password)
    // full load: a person opens the address of the link
    await visitor.page.goto(url)
    await expect(
        visitor.page.getByRole('heading', { name: 'Link not available', exact: true })
    ).toBeVisible()
    await visitor.close()
})

test('a large file with no free place says so in its preview', async ({
    page,
    browser,
    baseURL,
    newMember,
}) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('large.txt', 12)])
    await expect(item(page, 'large.txt')).toBeVisible()
    const url = await copyLink(page, 'large.txt')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // The server says this of a large file when each place of the link is taken, which a browser cannot set up
    let isBusy = true
    await guest.route('**/api/drive/share/document', async route => {
        const response = await route.fetch()
        const json = { ...(await response.json()), ...(isBusy && { isBusy }) }
        await route.fulfill({ response, json })
    })
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await expect(guest.getByRole('alert')).toHaveText(
        'Too many downloads run at this time. Wait until one of them ends, then try again.'
    )
    await expect(guest.getByText('Could not show this file.')).toHaveCount(0)

    isBusy = false
    await guest.getByRole('button', { name: 'Try again' }).click()
    await expect(guest.getByText('aaaaaaaaaaaa')).toBeVisible()
    await visitor.close()
})

test('the page of a file on a phone', async ({ page, browser, baseURL, newMember }) => {
    await openDriveAs(page, await newMember())
    await chooseFiles(page, [textFile('phone.txt', 12)])
    await expect(item(page, 'phone.txt')).toBeVisible()
    const url = await copyLink(page, 'phone.txt')

    const visitor = await newVisitor(browser, baseURL, PHONE)
    // full load: a visitor opens the address of the link
    await visitor.page.goto(url)
    await expect(visitor.page.getByText('aaaaaaaaaaaa')).toBeVisible()
    await expect(visitor.page.getByRole('button', { name: 'Download phone.txt' })).toBeVisible()
    expect(visitor.problems).toEqual([])
    await visitor.close()
})
