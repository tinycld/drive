import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'
import { trackRealtimeClients } from '../../tinycld/tests/e2e/realtime-release'
import { createDriveItem, openShareDialog, uploadFileAsDriveItem } from './helpers'

// A public link to a folder, as its anonymous visitor uses it: open a
// subfolder, go back by the path, preview a file, download one file, and
// download the folder as a zip.
//
// The folder tree is made through REST as the test user: it is the fixture,
// not what this spec covers, and uploading files into subfolders through the
// UI is covered by the upload specs. The link is made through the share
// dialog. The page has one layout at every width (a single-column list in a
// dialog pinned to `presentation="dialog"`, as a file link's page is), so there
// is no phone run.
//
// The server rules (items outside the tree, the trash, a zip counted as one
// download and its refusal) are covered by
// server/endpoints_public_folder_share_test.go.

function writeFixture(name: string, content: string): string {
    const path = join(tmpdir(), `${Date.now()}-${name}`)
    writeFileSync(path, content)
    return path
}

async function seedFolderTree(folderName: string) {
    const root = await createDriveItem({ name: folderName, isFolder: true })
    const sub = await createDriveItem({ name: 'sub', isFolder: true, parent: root.id })
    await uploadFileAsDriveItem({
        fixturePath: writeFixture('a.txt', 'alpha'),
        name: 'a.txt',
        mimeType: 'text/plain',
        parent: root.id,
    })
    await uploadFileAsDriveItem({
        fixturePath: writeFixture('b.txt', 'bravo'),
        name: 'b.txt',
        mimeType: 'text/plain',
        parent: sub.id,
    })
}

async function copyPublicLink(page: Page, folderName: string): Promise<string> {
    await login(page)
    await navigateToPackage(page, 'drive')
    const dialog = await openShareDialog(page, folderName)
    await dialog.getByText('Restricted', { exact: true }).click()
    await expect(dialog.getByText('Anyone with the link', { exact: true })).toBeVisible()
    await dialog.getByText('Copy public link', { exact: true }).click()
    await expect(dialog.getByText('Copied!', { exact: true }).first()).toBeVisible()
    return page.evaluate(() => navigator.clipboard.readText())
}

test('an anonymous visitor browses and downloads a shared folder', async ({
    page,
    context,
    browser,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const folderName = `folder-link-${Date.now()}`
    await seedFolderTree(folderName)
    const url = await copyPublicLink(page, folderName)

    const visitorContext = await browser.newContext({ acceptDownloads: true })
    trackRealtimeClients(visitorContext)
    try {
        const visitor = await visitorContext.newPage()
        await visitor.goto(new URL(url).pathname)

        await expect(visitor.getByText(folderName, { exact: true }).first()).toBeVisible()
        await expect(visitor.getByRole('button', { name: 'Open folder sub' })).toBeVisible()
        await expect(visitor.getByRole('button', { name: 'Preview a.txt' })).toBeVisible()

        // Into the subfolder, and one file down from it.
        await visitor.getByRole('button', { name: 'Open folder sub' }).click()
        await expect(visitor.getByRole('button', { name: 'Preview b.txt' })).toBeVisible()
        const fileDownload = visitor.waitForEvent('download')
        await visitor.getByRole('button', { name: 'Download b.txt' }).click()
        const file = await fileDownload
        expect(file.suggestedFilename()).toBe('b.txt')
        expect(readFileSync(await file.path(), 'utf8')).toBe('bravo')

        // Back up by the path.
        await visitor.getByRole('link', { name: folderName }).click()
        await expect(visitor.getByRole('button', { name: 'Preview a.txt' })).toBeVisible()

        // The preview replaces the list in the same dialog, and goes back to it.
        await visitor.getByRole('button', { name: 'Preview a.txt' }).click()
        const preview = visitor.getByTestId('share-folder-preview')
        await expect(preview).toBeVisible()
        await expect(preview.getByText('text/plain', { exact: false })).toBeVisible()
        await expect(visitor.getByRole('button', { name: 'Preview a.txt' })).toHaveCount(0)
        await visitor.getByRole('button', { name: 'Back to folder' }).click()
        await expect(preview).toHaveCount(0)
        await expect(visitor.getByRole('button', { name: 'Preview a.txt' })).toBeVisible()

        // The whole folder as a zip.
        const zipDownload = visitor.waitForEvent('download')
        await visitor.getByRole('button', { name: 'Download all as zip' }).click()
        const zip = await zipDownload
        expect(zip.suggestedFilename()).toBe(`${folderName}.zip`)
        const bytes = readFileSync(await zip.path())
        expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK')
    } finally {
        await visitorContext.close()
    }
})

// A revoked link once put the share page in a loop that fetched the link's
// metadata again and again; the page must settle on "Link expired".
test('a revoked folder link shows Link expired and stops fetching', async ({
    page,
    context,
    browser,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const folderName = `folder-link-revoked-${Date.now()}`
    await createDriveItem({ name: folderName, isFolder: true })
    const url = await copyPublicLink(page, folderName)
    const dialog = page.getByTestId('share-dialog')
    await dialog.getByText('Revoke', { exact: true }).click()
    await expect(dialog.getByText('Restricted', { exact: true })).toBeVisible()

    const visitorContext = await browser.newContext()
    trackRealtimeClients(visitorContext)
    try {
        const visitor = await visitorContext.newPage()
        const metadataPath = new URL(url).pathname.replace(
            '/p/drive/share/',
            '/api/drive/share-link/'
        )
        let metadataFetches = 0
        visitor.on('request', request => {
            if (new URL(request.url()).pathname === metadataPath) metadataFetches++
        })
        // A dead link is the visitor's state, not a bug: nothing is reported.
        // With no Sentry DSN in e2e, a report prints this line to the console.
        const reports: string[] = []
        visitor.on('console', message => {
            if (message.text().includes('query.error')) reports.push(message.text())
        })

        await visitor.goto(new URL(url).pathname)
        await expect(visitor.getByText('Link expired', { exact: true })).toBeVisible()
        // A loop never lets the network go quiet, so this times out on one.
        await visitor.waitForLoadState('networkidle')
        await expect(visitor.getByText('Link expired', { exact: true })).toBeVisible()
        expect(metadataFetches).toBeLessThanOrEqual(2)
        expect(reports).toEqual([])
    } finally {
        await visitorContext.close()
    }
})
