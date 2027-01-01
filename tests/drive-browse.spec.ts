import { expect, login, navigateToPackage, test } from '@tinycld/core/e2e-helpers'

test('the app opens Drive and shows its heading', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'drive')
    await expect(page.getByRole('heading', { name: 'My Files', exact: true })).toBeVisible()
})
