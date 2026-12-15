import { closeSync, ftruncateSync, openSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import {
    createInvitedUser,
    login,
    navigateToPackage,
    openSettingsItem,
} from '@tinycld/core/e2e-helpers'
import { dismissErrorOverlay } from './helpers'

const GB = 1024 * 1024 * 1024

// The per-user limit is one setting for every user, and other specs upload as
// the shared test user in parallel. A limit of 1 GB is far above what they
// store, so they are not refused while this test runs; the test uploads as its
// own user, who owns nothing yet.
async function setPerUserLimit(page: Page, gb: string) {
    await openSettingsItem(page, 'Storage')
    await page.getByTestId('limitGb').fill(gb)
    const save = page.getByRole('button', { name: 'Save Limit' })
    await save.click()
    // The form resets to the saved value, so the button is disabled again.
    await expect(save).toBeDisabled()
}

// A sparse file: it has the size, but no data on disk. Drive refuses it
// before it reads or sends a byte of it.
function sparseFile(path: string, size: number): string {
    const fd = openSync(path, 'w')
    ftruncateSync(fd, size)
    closeSync(fd)
    return path
}

test.describe('Drive — upload limits', () => {
    test('a file larger than the storage left is refused before it uploads', async ({
        page,
    }, testInfo) => {
        await login(page)
        await setPerUserLimit(page, '1')
        const { inviteePage: own, close } = await createInvitedUser(page, 'uploadlimit')
        try {
            await navigateToPackage(own, 'drive', {
                waitFor: own.getByTestId('package-sidebar-mounted'),
            })
            await dismissErrorOverlay(own)

            const file = sparseFile(testInfo.outputPath('too-big.bin'), 1.5 * GB)
            // The toolbar's Upload control is a <label> around a file input.
            await own.locator('label[title="Upload"] input[type="file"]').setInputFiles(file)

            await expect(
                own.getByText('File is 1.5 GB. You have 1.0 GB of storage space left.')
            ).toBeVisible()
        } finally {
            await close()
            await setPerUserLimit(page, '0')
        }
    })
})
