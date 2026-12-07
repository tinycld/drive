import { expect, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import {
    deleteResource,
    mkcol,
    nameFromHref,
    propfind,
    putFile,
    rawWebdavRequest,
    WEBDAV_ALIAS_PREFIX,
    WEBDAV_PREFIX,
    webdavFetch,
} from './webdav-helpers'

// Single-org: the WebDAV tree hangs directly off the mount, with no
// /<orgSlug>/ segment. The mount is /dav/drive, under the namespace reserved
// for DAV mounts; /drive, where it mounted before, is an alias.
const DAV_ROOT = '/'
const DAV_ROOT_HREF = `${WEBDAV_PREFIX}/`

test.describe('Drive — WebDAV', () => {
    test('root PROPFIND matches the names visible in the web UI', async ({ page }) => {
        // Snapshot folder names visible in the web UI at the drive root.
        await login(page)
        await navigateToPackage(page, 'drive', {
            waitFor: page.getByTestId('package-sidebar-mounted'),
        })
        // Wait for any seeded root folder to appear before snapshotting.
        await expect(page.getByText('Projects').first()).toBeVisible()

        const expectedRootNames = ['Projects', 'Personal', 'Archive']
        for (const name of expectedRootNames) {
            await expect(page.getByText(name).first()).toBeVisible()
        }

        // PROPFIND the same root over WebDAV.
        const responses = await propfind(DAV_ROOT, '1')
        const hrefs = responses.map(r => r.href)
        const webdavNames = new Set(
            responses.filter(r => r.href !== DAV_ROOT_HREF).map(r => nameFromHref(r.href))
        )

        for (const name of expectedRootNames) {
            expect(
                webdavNames.has(name),
                `WebDAV listing missing "${name}". Got hrefs: ${JSON.stringify(hrefs)}`
            ).toBe(true)
        }
    })

    test('PUT via WebDAV becomes visible in the web UI', async ({ page }) => {
        const fileName = `webdav-put-${Date.now()}.txt`
        const body = 'sync test file body'

        try {
            await putFile(`/${fileName}`, body, 'text/plain')

            await login(page)
            await navigateToPackage(page, 'drive', {
                waitFor: page.getByTestId('package-sidebar-mounted'),
            })
            // The drive root mixes seeded fixtures with files from
            // earlier suites, so the WebDAV-injected row often lands
            // below the FlashList viewport. Filter the list with the
            // search box so we get a deterministic single-row view to
            // assert against, regardless of how many neighbouring rows
            // the run accumulated. Drive rows render as accessibility
            // buttons whose name is `<filename> <Month D, YYYY>`.
            await page.getByPlaceholder('Search in Files').fill(fileName)
            await expect(
                page.getByLabel(new RegExp(`^${escapeRegex(fileName)} `)).filter({ visible: true })
            ).toBeVisible()
        } finally {
            await deleteResource(`/${fileName}`)
        }
    })

    test('MKCOL via WebDAV becomes visible in the web UI', async ({ page }) => {
        const folderName = `webdav-mkcol-${Date.now()}`

        try {
            await mkcol(`/${folderName}/`)

            await login(page)
            await navigateToPackage(page, 'drive', {
                waitFor: page.getByTestId('package-sidebar-mounted'),
            })
            // Same filter-with-search trick as the PUT test above; the
            // WebDAV-created folder otherwise tends to land outside the
            // FlashList viewport and toBeVisible() rejects it.
            await page.getByPlaceholder('Search in Files').fill(folderName)
            await expect(
                page
                    .getByLabel(new RegExp(`^${escapeRegex(folderName)} `))
                    .filter({ visible: true })
            ).toBeVisible()
        } finally {
            await deleteResource(`/${folderName}/`)
        }
    })

    test('UI-side create + rename is visible in WebDAV', async ({ page }) => {
        // Drive the real UI (New folder dialog, then the rename prompt) so the
        // write goes through useMutation/pbtsdb exactly as a user's would, then
        // assert via PROPFIND that both states reach the WebDAV view.
        const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        const original = `webdav-roundtrip-src-${stamp}`
        const renamed = `webdav-roundtrip-dst-${stamp}`

        await login(page)
        await navigateToPackage(page, 'drive', {
            waitFor: page.getByTestId('package-sidebar-mounted'),
        })

        await page.getByRole('button', { name: 'New folder' }).click()
        const nameInput = page.getByPlaceholder('Untitled folder')
        await expect(nameInput).toBeVisible()
        await nameInput.fill(original)
        await page.getByRole('button', { name: 'Create' }).click()

        // Surface the new row: at the seeded root it can sort off-screen and be
        // virtualized out of the listing even though it's in the data.
        const search = page.getByPlaceholder('Search in Files')
        await search.fill(original)
        const row = page.getByLabel(new RegExp(`^${escapeRegex(original)} `)).filter({
            visible: true,
        })
        await expect(row).toBeVisible()

        try {
            // Assert the created folder is in the WebDAV root listing.
            const before = await propfind(DAV_ROOT, '1')
            const beforeNames = new Set(
                before.filter(r => r.href !== DAV_ROOT_HREF).map(r => nameFromHref(r.href))
            )
            expect(beforeNames.has(original), `WebDAV missing newly-created "${original}"`).toBe(
                true
            )

            // Rename through the toolbar prompt.
            await row.click()
            await page.getByLabel('Rename', { exact: true }).click()
            const renameInput = page.getByTestId('drive-name-prompt-input')
            await expect(renameInput).toBeVisible()
            await renameInput.clear()
            await renameInput.fill(renamed)
            await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()

            await search.fill(renamed)
            await expect(
                page.getByLabel(new RegExp(`^${escapeRegex(renamed)} `)).filter({ visible: true })
            ).toBeVisible()

            // PROPFIND again: new name visible, old name gone.
            const after = await propfind(DAV_ROOT, '1')
            const afterNames = new Set(
                after.filter(r => r.href !== DAV_ROOT_HREF).map(r => nameFromHref(r.href))
            )
            expect(afterNames.has(renamed), `WebDAV missing renamed "${renamed}"`).toBe(true)
            expect(afterNames.has(original), `WebDAV still has stale "${original}"`).toBe(false)
        } finally {
            await deleteResource(`/${renamed}/`)
        }
    })

    test('old /webdav prefix no longer routes to WebDAV', async () => {
        // /webdav/ used to return a 207 Multistatus PROPFIND response. After
        // the rename, the route is unbound; the request falls through to the
        // static handler and is served either 404 or 200 (SPA shell). Either
        // way it's NOT WebDAV — assert by status, since 207 would mean the old
        // route is still alive.
        const status = await rawWebdavRequest('PROPFIND', '/webdav/')
        expect(status).not.toBe(207)
    })

    test('the older /drive path still serves the tree, with hrefs under /drive', async () => {
        // A client set up before the mount moved to /dav/drive keeps working:
        // the alias serves the full protocol, not a redirect, and never sends
        // the client a path it did not ask for. The test works in a folder of
        // its own: other workers write to the drive root while it runs, so two
        // listings of the root taken one after the other can differ.
        const folder = `/webdav-alias-${Date.now()}`
        await mkcol(`${folder}/`)
        try {
            const put = await webdavFetch('PUT', `${folder}/via-alias.txt`, {
                body: 'written through the alias',
                contentType: 'text/plain',
                prefix: WEBDAV_ALIAS_PREFIX,
            })
            expect([201, 204]).toContain(put.status)

            const viaMount = await propfind(`${folder}/`, '1')
            const viaAlias = await propfind(`${folder}/`, '1', WEBDAV_ALIAS_PREFIX)
            const names = (responses: typeof viaMount) =>
                responses
                    .filter(r => r.isCollection === false)
                    .map(r => nameFromHref(r.href))
                    .sort()
            expect(names(viaMount)).toEqual(['via-alias.txt'])
            expect(names(viaAlias)).toEqual(['via-alias.txt'])
            for (const r of viaAlias) {
                expect(
                    r.href.startsWith(`${WEBDAV_ALIAS_PREFIX}${folder}/`),
                    `alias href ${r.href}`
                ).toBe(true)
            }
            for (const r of viaMount) {
                expect(
                    r.href.startsWith(`${WEBDAV_PREFIX}${folder}/`),
                    `mount href ${r.href}`
                ).toBe(true)
            }
        } finally {
            await deleteResource(`${folder}/`)
        }
    })
})

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
