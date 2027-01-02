import { expect, login, loginAs, navigateToPackage, PHONE, test } from '@tinycld/core/e2e-helpers'
import { chooseFiles, heading, item, openItem, textFile, uploadButton } from './helpers'

test.use({ viewport: PHONE })

const up = 'Go up'

test('back goes up one folder at a time', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    await openItem(page, 'Projects')
    await openItem(page, 'Engineering')
    await openItem(page, 'API Documentation')
    await expect(item(page, 'API v2 Reference.pdf')).toBeVisible()
    for (const name of ['Engineering', 'Projects', 'My Files']) {
        await page.getByRole('button', { name: up }).filter({ visible: true }).click()
        await expect(heading(page, name)).toBeVisible()
    }
})

test('the button of a phone uploads a file', async ({ page, newMember }) => {
    const member = await newMember()
    await loginAs(page, member.email, member.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    // A press of the test scrolls to a button that is out of the screen. A person cannot
    await expect(uploadButton(page)).toBeInViewport({ ratio: 1 })
    await chooseFiles(page, [textFile('from-phone.txt')])
    await expect(item(page, 'from-phone.txt')).toBeVisible()
})

// A card of a phone has no column of the owner
test('the name of a card says only what it shows', async ({ page, newMember }) => {
    const member = await newMember()
    await loginAs(page, member.email, member.password)
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
    await chooseFiles(page, [textFile('said.txt')])
    await expect(item(page, 'said.txt')).toBeVisible()
    await expect(item(page, 'said.txt')).not.toHaveAccessibleName(/\bme\b/)
    await expect(item(page, 'said.txt')).toHaveAccessibleName(/^said\.txt /)
})
