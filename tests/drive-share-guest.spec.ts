// The sign-in by code at a commentor or editor link: a person with no account proves an address and becomes a guest of the
// file. The code comes from the mail that the test server keeps. The editor of `drivestub` shows what the guest can do
import type { Page } from '@playwright/test'
import { expect, PHONE, signInOnDevice, type TestServer, test } from '@tinycld/core/e2e-helpers'
import { openDriveAs } from './helpers'
import { chooseRole, dialog, done, openShare } from './share-steps'
import { copyLink, newVisitor, storedFile } from './visitor'

const STUB = 'application/x-drivestub'

const addressOf = (name: string) => `${name}-${Date.now()}-${Math.random()}@example.com`

/** The code in the newest mail to `email`, which the route sent before its answer. */
async function codeFor(server: TestServer, email: string) {
    const mail = (await server.mail({ to: email, kind: 'app' })).at(-1)
    return /\b\d{6}\b/.exec(mail?.text ?? '')?.[0] ?? ''
}

const signInButton = (page: Page) =>
    page.getByRole('button', { name: 'Sign in with your email', exact: true })
const form = (page: Page) => page.getByRole('dialog')
const codeStep = (page: Page) => form(page).getByRole('textbox', { name: 'Code' })
const codeHeading = (page: Page, email: string) =>
    form(page).getByRole('heading', { name: `We sent a code to ${email}.`, exact: true })
const notice = (page: Page) => page.getByRole('heading', { name: /^You are signed in as / })

async function askCode(page: Page, email: string) {
    await signInButton(page).click()
    await sendAddress(page, email)
}

async function sendAddress(page: Page, email: string) {
    await form(page).getByRole('textbox', { name: 'Email' }).fill(email)
    await form(page).getByRole('button', { name: 'Send code', exact: true }).click()
    await expect(codeHeading(page, email)).toBeFocused()
}

async function sendCode(page: Page, code: string, name?: string) {
    await codeStep(page).fill(code)
    if (name) await form(page).getByRole('textbox', { name: 'Your name' }).fill(name)
    await form(page).getByRole('button', { name: 'Sign in', exact: true }).click()
}

test('a commentor signs in with a code, and a wrong code keeps what they wrote', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    const plan = { name: 'plan.stub', mimeType: STUB, content: 'plan', owner: boss.id }
    await storedFile(asBoss, plan)
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'plan.stub', 'Commentor')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    const editor = guest.getByTestId('stub-share-editor')
    await expect(editor).toContainText('As: anon')
    await expect(guest.getByText('You can comment on this file after you sign in.')).toBeVisible()

    await signInButton(guest).click()
    const email = form(guest).getByRole('textbox', { name: 'Email' })
    await expect(email).toBeFocused()
    await email.fill('not-an-address')
    await form(guest).getByRole('button', { name: 'Send code', exact: true }).click()
    await expect(form(guest).getByText('Enter a valid email address')).toBeVisible()
    const address = addressOf('nia')
    await email.fill(address)
    await form(guest).getByRole('button', { name: 'Send code', exact: true }).click()
    await expect(codeHeading(guest, address)).toBeFocused()
    expect(visitor.problems).toEqual([])

    const code = await codeFor(server, address)
    const wrong = code === '000000' ? '000001' : '000000'
    await sendCode(guest, wrong, 'Nia')
    await expect(
        form(guest).getByText('This code is not valid or has ended. Ask for a new one.')
    ).toBeVisible()
    await expect(codeStep(guest)).toHaveValue(wrong)
    await expect(form(guest).getByRole('textbox', { name: 'Your name' })).toHaveValue('Nia')
    // The browser logs the refusal of the wrong code
    visitor.problems.length = 0

    await sendCode(guest, code)
    await expect(form(guest)).toHaveCount(0)
    await expect(notice(guest)).toHaveText(
        `You are signed in as ${address}. You can comment on this file.`
    )
    await expect(notice(guest)).toBeFocused()
    await expect(editor).toContainText('As: guest')
    await expect(editor).toContainText('Role: commentor')
    await expect(guest.getByTestId('stub-share-name')).toHaveText('Nia')
    await expect(signInButton(guest)).toHaveCount(0)
    // the address is the subject: the sign-in keeps the visitor on the page of the link
    await expect(guest).toHaveURL(url)

    await guest.reload()
    await expect(editor).toContainText('As: guest')
    await expect(signInButton(guest)).toHaveCount(0)
    expect(visitor.problems).toEqual([])
    await visitor.close()
})

test('a guest of one link signs in again at a second link with the same address', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    for (const name of ['first.stub', 'second.stub']) {
        await storedFile(asBoss, { name, mimeType: STUB, content: name, owner: boss.id })
    }
    await openDriveAs(page, boss)
    const first = await copyLink(page, 'first.stub', 'Editor')
    const second = await copyLink(page, 'second.stub', 'Commentor')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    const address = addressOf('editor')
    // full load: a visitor opens the address of the link
    await guest.goto(first)
    await askCode(guest, address)
    await sendCode(guest, await codeFor(server, address), 'Edie')
    await expect(notice(guest)).toHaveText(/You can edit this file\.$/)
    await expect(guest.getByTestId('stub-share-editor')).toContainText('Role: editor')

    // full load: a visitor opens the address of another link
    await guest.goto(second)
    await expect(guest.getByTestId('stub-share-editor')).toContainText('As: anon')
    await askCode(guest, address)
    const code = await codeFor(server, address)
    await sendCode(guest, code)
    // A sign-in would take the place of the session that the device has
    await expect(
        form(guest).getByText('You are signed in already. Sign out first, then try again.')
    ).toBeVisible()
    await form(guest).getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(form(guest).getByRole('heading', { name: /^You are signed out/ })).toBeFocused()
    // The code was not used
    await expect(codeStep(guest)).toHaveValue(code)
    await form(guest).getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(notice(guest)).toHaveText(/You can comment on this file\.$/)
    await expect(guest.getByTestId('stub-share-editor')).toContainText('As: guest')
    await expect(guest.getByTestId('stub-share-name')).toHaveText('Edie')
    await visitor.close()
})

test('a refusal of the sign-in has its text, and keeps the code', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await storedFile(asBoss, { name: 'memo.stub', mimeType: STUB, content: 'memo', owner: boss.id })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'memo.stub', 'Commentor')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await askCode(guest, addressOf('late'))
    const message =
        'This file has too many attached files to give you more rights. Tell the person who sent the link.'
    await guest.route('**/api/drive/share/verify', route =>
        route.fulfill({ status: 409, json: { error: { code: 'too_many_shared_items', message } } })
    )
    await sendCode(guest, '123456', 'Lee')
    await expect(form(guest).getByText(message)).toBeVisible()
    await expect(codeStep(guest)).toHaveValue('123456')
    await guest.unroute('**/api/drive/share/verify')

    await openShare(page, 'memo.stub')
    await dialog(page).getByRole('button', { name: 'Revoke' }).click()
    await expect(dialog(page).getByTestId('share-link-row')).toHaveCount(0)
    await form(guest).getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(
        form(guest).getByText('This link is not open now. Ask the person who sent it.')
    ).toBeVisible()
    await expect(codeStep(guest)).toHaveValue('123456')
    await visitor.close()
})

test('a new code goes to the same address, and another address begins fresh', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await storedFile(asBoss, { name: 'news.stub', mimeType: STUB, content: 'news', owner: boss.id })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'news.stub', 'Commentor')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    const address = addressOf('again')
    await askCode(guest, address)
    const first = await codeFor(server, address)
    await sendCode(guest, first === '000000' ? '000001' : '000000', 'Ada')
    const wrong = form(guest).getByText('This code is not valid or has ended. Ask for a new one.')
    await expect(wrong).toBeVisible()

    const another = form(guest).getByRole('button', { name: 'Send a new code', exact: true })
    await another.click()
    await expect.poll(async () => (await server.mail({ to: address, kind: 'app' })).length).toBe(2)
    await expect(codeHeading(guest, address)).toBeFocused()
    await expect(codeStep(guest)).toHaveValue('')
    await expect(wrong).toHaveCount(0)
    await expect(form(guest).getByRole('textbox', { name: 'Your name' })).toHaveValue('Ada')

    const limit = 'Too many codes or tries. Wait 15 minutes and try again.'
    await guest.route('**/api/drive/share/code', route =>
        route.fulfill({
            status: 429,
            json: { error: { code: 'too_many_requests', message: limit } },
        })
    )
    await another.click()
    await expect(form(guest).getByText(limit)).toBeVisible()
    await guest.unroute('**/api/drive/share/code')

    await codeStep(guest).fill('000000')
    await form(guest).getByRole('button', { name: 'Use another address' }).click()
    await sendAddress(guest, addressOf('other'))
    await expect(codeStep(guest)).toHaveValue('')
    await expect(form(guest).getByText(limit)).toHaveCount(0)
    await visitor.close()
})

test('a guest of a file with no editor opens it in Drive, and can sign out', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await storedFile(asBoss, {
        name: 'list.txt',
        mimeType: 'text/plain',
        content: 'milk',
        owner: boss.id,
    })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'list.txt', 'Editor')

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await expect(
        guest.getByText('You can open this file in Drive after you sign in.')
    ).toBeVisible()
    const address = addressOf('lou')
    await askCode(guest, address)
    await sendCode(guest, await codeFor(server, address))
    await expect(notice(guest)).toHaveText(/You can open this file in Drive\.$/)

    await guest.reload()
    await expect(notice(guest)).toHaveText(/You can open this file in Drive\.$/)
    await expect(guest.getByRole('link', { name: 'Open in Drive' })).toHaveAttribute(
        'href',
        /\/drive.*file=/
    )
    await guest.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(guest.getByRole('heading', { name: 'You are signed out.' })).toBeFocused()
    await expect(signInButton(guest)).toBeVisible()
    await expect(notice(guest)).toHaveCount(0)
    await visitor.close()
})

test('a guest can sign out with a weaker share, and also at a viewer link', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const boss = await newMember()
    const asBoss = await signInOnDevice(server, boss)
    await storedFile(asBoss, { name: 'rota.stub', mimeType: STUB, content: 'rota', owner: boss.id })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'rota.stub', 'Commentor')
    const linkRole = async (role: string) => {
        await openShare(page, 'rota.stub')
        await chooseRole(page, 'Link role', role)
        await done(page)
    }

    const visitor = await newVisitor(browser, baseURL)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    const address = addressOf('ole')
    await askCode(guest, address)
    await sendCode(guest, await codeFor(server, address))
    await expect(notice(guest)).toHaveText(/You can comment on this file\.$/)

    await linkRole('Editor')
    await guest.reload()
    await expect(notice(guest)).toHaveText(/You can comment on this file\.$/)
    await expect(guest.getByText('You can edit this file after you sign in.')).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()

    await linkRole('Viewer')
    await guest.reload()
    await expect(notice(guest)).toHaveText(/You can comment on this file\.$/)
    // The server does not answer the sign-out
    await guest.route('**/api/auth/sign-out', route => route.abort())
    await guest.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(
        guest.getByRole('heading', {
            name: 'You are signed out on this device. The server did not confirm it.',
        })
    ).toBeFocused()
    await expect(notice(guest)).toHaveCount(0)
    await visitor.close()
})

test('an account of the organization is asked to sign in, also on a phone', async ({
    page,
    browser,
    baseURL,
    newMember,
    server,
}) => {
    const [boss, member] = [await newMember(), await newMember()]
    const asBoss = await signInOnDevice(server, boss)
    await storedFile(asBoss, {
        name: 'notes.txt',
        mimeType: 'text/plain',
        content: 'the notes',
        owner: boss.id,
    })
    await openDriveAs(page, boss)
    const url = await copyLink(page, 'notes.txt', 'Editor')

    const visitor = await newVisitor(browser, baseURL, PHONE)
    const guest = visitor.page
    // full load: a visitor opens the address of the link
    await guest.goto(url)
    await expect(guest.getByText('the notes')).toBeVisible()
    await askCode(guest, member.email)
    await sendCode(guest, await codeFor(server, member.email))
    await expect(
        form(guest).getByText('Sign in with your account to open this file.')
    ).toBeVisible()
    await expect(form(guest).getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
    await expect(form(guest).getByText('Open the link again after you sign in.')).toBeVisible()
    await visitor.close()
})
