// The page of a link on a phone: each button is fully on the screen, also with long names. A press of a test scrolls to
// a button that is out, so each one is checked before
import type { Locator } from '@playwright/test'
import { expect, PHONE, signInOnDevice, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs } from './helpers'
import { folderRow, insert } from './seed'
import { copyLink, newVisitor, storedFile } from './visitor'

const LONG = 'quarterly_report_of_all_regions_and_all_teams_final_version_for_the_board_2027'

async function isOnScreen(...buttons: Locator[]) {
    for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 })
}

test('the buttons of the link of a folder are on the screen of a phone', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    const folder = await insert(asBoss, 'drive/items', folderRow(LONG, boss.id))
    const name = `${LONG}.txt`
    const file = { name, mimeType: 'text/plain', content: 'words', owner: boss.id, parent: folder }
    await storedFile(asBoss, file)
    await openDriveAs(page, boss)
    const url = await copyLink(page, LONG)

    const visitor = await newVisitor(browser, baseURL, PHONE)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await isOnScreen(
        guest.getByRole('button', { name: 'Download all' }),
        guest.getByRole('button', { name: `Download ${name}` })
    )
    await visitor.close()
})

test('the buttons of the link of a file are on the screen of a phone', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    const name = `${LONG}.txt`
    await storedFile(asBoss, { name, mimeType: 'text/plain', content: 'words', owner: boss.id })
    await openDriveAs(page, boss)
    const url = await copyLink(page, name, 'Commentor')

    const visitor = await newVisitor(browser, baseURL, PHONE)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    const download = guest.getByRole('button', { name: `Download ${name}` })
    const signIn = guest.getByRole('button', { name: 'Sign in with your email', exact: true })
    await isOnScreen(download, signIn)
    await signIn.click()

    const dialog = guest.getByRole('dialog')
    const email = `a.very.long.address.of.a.person.${Date.now()}@example.com`
    await dialog.getByRole('textbox', { name: 'Email' }).fill(email)
    const send = dialog.getByRole('button', { name: 'Send code', exact: true })
    await isOnScreen(send, dialog.getByRole('button', { name: 'Cancel', exact: true }))
    await send.click()
    const another = dialog.getByRole('button', { name: 'Use another address' })
    const enter = dialog.getByRole('button', { name: 'Sign in', exact: true })
    await isOnScreen(another, enter)
    await expect.poll(async () => (await server.mail({ to: email, kind: 'app' })).length).toBe(1)
    const mail = (await server.mail({ to: email, kind: 'app' }))[0]
    const code = /\b\d{6}\b/.exec(mail?.text ?? '')?.[0] ?? ''
    await dialog.getByRole('textbox', { name: 'Code' }).fill(code)
    await enter.click()

    await expect(guest.getByRole('heading', { name: /^You are signed in as / })).toBeVisible()
    await isOnScreen(
        download,
        guest.getByRole('link', { name: 'Open in Drive' }),
        guest.getByRole('button', { name: 'Sign out', exact: true })
    )
    await visitor.close()
})
