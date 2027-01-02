// What is on its way at a sign-out shows nothing to the next person of the page. The app has one document from the
// first sign-in to the end: a load would empty each store, and nothing could fail
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import {
    appShell,
    expect,
    navigateToPackage,
    signInOnDevice,
    signInWith,
    signOut,
    test,
} from '@tinycld/core/e2e-helpers'
import {
    chooseAction,
    chooseFiles,
    chooseFolder,
    dropPaths,
    heading,
    item,
    openDriveAs,
    openItem,
    textFile,
    uploadButton,
} from './helpers'
import { fileOp, folderRow, insert, write } from './seed'

/** Holds each write of the items of drive from `start` on, and counts them. */
async function holdWrites(page: Page) {
    let isHolding = false
    let count = 0
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        server.onMessage(message => socket.send(message))
        socket.onMessage(message => {
            const text = String(message)
            // The records of drive only: the next person writes a setting of the view
            const isHeld =
                isHolding && JSON.parse(text).t === 'write' && text.includes('drive/items')
            if (isHeld) count += 1
            else server.send(message)
        })
    })
    return {
        start: () => {
            isHolding = true
        },
        count: () => count,
    }
}

async function signInAs(page: Page, person: { email: string; password: string }) {
    await signInWith(page, person.email, person.password)
    await expect(appShell(page)).toBeVisible()
    await navigateToPackage(page, 'drive', { waitFor: heading(page, 'My Files') })
}

const TOASTS = /secret|moved|not saved|wasn't saved|went wrong|was not made|could not/i

/**
 * Keeps each text of the first person that comes to the page from now on. A toast of a failure goes away by itself, so a
 * later look at the page does not prove that none came
 */
async function watchTexts(page: Page) {
    const seen = await page.evaluateHandle(pattern => {
        const texts: string[] = []
        const wanted = new RegExp(pattern, 'i')
        const keep = (node: Node) => {
            if (wanted.test(node.textContent ?? '')) texts.push(node.textContent ?? '')
        }
        new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'characterData') keep(record.target)
                record.addedNodes.forEach(keep)
            }
        }).observe(document.body, { childList: true, characterData: true, subtree: true })
        return texts
    }, TOASTS.source)
    return () => seen.jsonValue()
}

async function showsNothingOfTheFirst(page: Page, cameSince: () => Promise<string[]>) {
    // First: the look at the page below waits, and a toast can go away in that time
    expect(await cameSince()).toEqual([])
    await expect(page.getByText(TOASTS)).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0)
}

test('a move, a rename and an upload on their way at a sign-out show nothing after it', async ({
    page,
    newMember,
    server,
}) => {
    const [first, second] = [await newMember(), await newMember()]
    const asFirst = await signInOnDevice(server, first)
    await insert(asFirst, 'drive/items', folderRow('Secret box', first.id))
    await write(asFirst, fileOp('secret-plan.txt', first.id))
    const asSecond = await signInOnDevice(server, second)
    await write(asSecond, fileOp('own.txt', second.id))

    const writes = await holdWrites(page)
    const uploads: PromiseWithResolvers<'send' | 'fail'>[] = []
    await page.route('**/api/files', async route => {
        const gate = Promise.withResolvers<'send' | 'fail'>()
        uploads.push(gate)
        if ((await gate.promise) === 'send') await route.continue()
        else await route.fulfill({ status: 500, json: { error: { code: 'internal' } } })
    })
    await openDriveAs(page, first)
    writes.start()
    await chooseAction(page, 'secret-plan.txt', 'Move')
    await chooseFolder(page, 'Secret box', 'Move here')
    await expect.poll(writes.count).toBe(1)
    // A second move of the same file waits for the first one
    await openItem(page, 'Secret box')
    await chooseAction(page, 'secret-plan.txt', 'Move')
    await chooseFolder(page, 'My Files', 'Move here')
    await chooseFiles(page, [textFile('secret-sent.txt'), textFile('secret-lost.txt')])
    await expect.poll(() => uploads.length).toBe(2)
    await page.getByRole('button', { name: 'Rename folder' }).click()
    await page.getByTestId('drive-name-prompt-input').fill('secret-new box')
    await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click()
    await expect.poll(writes.count).toBe(2)

    // The dialog of the name stays until the save works, so the session ends from another tab
    const other = await page.context().newPage()
    // full load: a second tab of the browser
    await other.goto('/')
    await signOut(other)
    await other.close()
    await signInWith(page, second.email, second.password)
    // The sign-in goes back to the folder of the address, which the second person cannot see
    await page.getByRole('link', { name: 'Go to My Files' }).click()
    await expect(heading(page, 'My Files')).toBeVisible()
    await expect(item(page, 'own.txt')).toBeVisible()
    const cameSince = await watchTexts(page)
    uploads[0]?.resolve('send')
    uploads[1]?.resolve('fail')
    // A page that is drawn after the late answers
    await openDrivePageAgain(page, item(page, 'own.txt'))
    await showsNothingOfTheFirst(page, cameSince)
    expect(writes.count()).toBe(2)
})

async function openDrivePageAgain(page: Page, shown: Locator) {
    await page.getByTestId('drive-view-grid').click()
    await expect(shown).toBeVisible()
    await page.getByTestId('drive-view-list').click()
    await expect(shown).toBeVisible()
}

// The guard is that of core (`untilUserChange` of its picker), not one of drive: this test covers core
test('files chosen after a sign-out are not shown to the next person', async ({
    page,
    newMember,
}) => {
    const [first, second] = [await newMember(), await newMember()]
    await openDriveAs(page, first)
    // The dialog of the files stays open while the session ends, as when another tab signs out
    const chooser = page.waitForEvent('filechooser')
    await uploadButton(page).click()
    const dialog = await chooser
    await signOut(page)
    await signInAs(page, second)
    const cameSince = await watchTexts(page)
    await dialog.setFiles([textFile('secret-late.txt')])
    await openDrivePageAgain(page, page.getByText('No files in this location'))
    await showsNothingOfTheFirst(page, cameSince)
})

/**
 * A large folder takes long to read: here the read of a dropped folder waits for `release`, which ends when the read
 * gave its answer. Set in the page that is open, as no load follows
 */
async function holdTheRead(page: Page) {
    const gate = await page.evaluateHandle(() => {
        const held = Promise.withResolvers<boolean>()
        const ended = Promise.withResolvers<void>()
        const entryOf = DataTransferItem.prototype.webkitGetAsEntry
        DataTransferItem.prototype.webkitGetAsEntry = function () {
            const entry = entryOf.call(this) as FileSystemDirectoryEntry
            const readerOf = entry.createReader.bind(entry)
            entry.createReader = () => {
                const reader = readerOf()
                const read = reader.readEntries.bind(reader)
                reader.readEntries = (done, failed) =>
                    void held.promise.then(isFailed => {
                        if (isFailed) {
                            failed?.(new DOMException('the disk is gone'))
                            ended.resolve()
                            return
                        }
                        read(entries => {
                            done(entries)
                            // An empty answer is the last one
                            if (entries.length === 0) ended.resolve()
                        }, failed)
                    })
                return reader
            }
            return entry
        }
        return { held, ended }
    })
    return (isFailed = false) =>
        gate.evaluate(async ({ held, ended }, fails) => {
            held.resolve(fails)
            await ended.promise
        }, isFailed)
}

test('a folder dropped before a sign-out is not shown to the next person', async ({
    page,
    newMember,
}, testInfo) => {
    const [first, second] = [await newMember(), await newMember()]
    await openDriveAs(page, first)
    const release = await holdTheRead(page)
    const folder = testInfo.outputPath('secret-trip')
    mkdirSync(folder, { recursive: true })
    writeFileSync(`${folder}/secret-notes.txt`, 'notes')
    mkdirSync(`${folder}/secret-empty`, { recursive: true })
    await dropPaths(page, [folder])
    await signOut(page)
    await signInAs(page, second)
    await expect(page.getByText('No files in this location')).toBeVisible()
    const cameSince = await watchTexts(page)
    await release()
    await openDrivePageAgain(page, page.getByText('No files in this location'))
    await showsNothingOfTheFirst(page, cameSince)
})

test('a dropped folder whose read fails after a sign-out shows nothing to the next person', async ({
    page,
    newMember,
}, testInfo) => {
    const [first, second] = [await newMember(), await newMember()]
    await openDriveAs(page, first)
    const release = await holdTheRead(page)
    const folder = testInfo.outputPath('secret-trip')
    mkdirSync(folder, { recursive: true })
    await dropPaths(page, [folder])
    await signOut(page)
    await signInAs(page, second)
    await expect(page.getByText('No files in this location')).toBeVisible()
    const cameSince = await watchTexts(page)
    await release(true)
    await openDrivePageAgain(page, page.getByText('No files in this location'))
    await showsNothingOfTheFirst(page, cameSince)
})
