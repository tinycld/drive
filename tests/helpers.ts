import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { TEST_USER_PASSWORD, TEST_USER_USERNAME } from '@tinycld/core/e2e-helpers'

// Mirrors bucketFor() in core/components/workspace/useBreakpoint.ts: below this
// width the app renders MobileLayout and drive rows open on a single tap. Keep
// in sync — a spec that declares a viewport either side of it gets a different
// open gesture.
const MOBILE_BREAKPOINT = 768

// Drive uses FrozenSlideStack inside its package layout, so navigating
// from /drive → /drive/folder/<id> → another folder keeps every prior
// folder screen mounted in the DOM. A bare `getByText('Projects')` will
// match hidden snapshots in those frozen routes alongside the active
// screen, and `.first()` may resolve to whichever one rendered first.
//
// driveItem is the row-level locator scoped to *visible* DOM, anchored
// on the package's grid/list row aria-label format
// (`<name> <Month D, YYYY>`).
export function driveItem(page: Page, name: string | RegExp): Locator {
    const namePattern = typeof name === 'string' ? new RegExp(`^${escapeRegex(name)} `) : name
    // Rows/cards are labelled clickable regions (not <button> — they contain
    // their own action buttons), so match on aria-label rather than role.
    return page.getByLabel(namePattern).filter({ visible: true }).first()
}

export async function openDriveItem(page: Page, name: string | RegExp) {
    await dismissErrorOverlay(page)
    const item = driveItem(page, name)
    await expect(item).toBeVisible()
    // Desktop opens on double-click, because a single click SELECTS (folders
    // and files alike) — that's what makes selection-scoped toolbar actions
    // (Rename, Move, Share) reachable for a folder without a modifier key.
    //
    // Touch keeps tap-to-open, the platform convention: there is no second
    // "click" on a phone, and selection there is a long-press. Mirror the app's
    // own ctx.isMobile branch by keying off the viewport the spec declares.
    const width = page.viewportSize()?.width ?? 1280
    if (width < MOBILE_BREAKPOINT) await item.click()
    else {
        // Open with two explicit clicks rather than dblclick(). The app detects
        // a double click itself, in useDoubleClick: it compares Date.now()
        // between the two press handlers and only opens when the gap is under
        // DOUBLE_CLICK_MS (300). That clock measures REACT HANDLER time, not
        // the gap Playwright puts on the wire — dblclick() sends its pair with
        // delay 0, but under CI load the work between the two handlers can
        // itself exceed 300ms. The app then reads two independent single
        // clicks, which SELECT twice and never open: the listing stays put with
        // the row merely selected, which is exactly what the failing runs
        // captured (Rename/Delete in the toolbar, heading still "My Files").
        //
        // Dispatching the pair IN THE PAGE makes the gap real DOM time instead
        // of two Playwright round-trips (each of which can itself exceed 300ms
        // under load). Synthetic events are the right tool precisely because
        // the thing under test here is the app's own Date.now() arithmetic, not
        // the browser's native click synthesis.
        await item.evaluate(el => {
            const opts = { bubbles: true, cancelable: true, view: window }
            for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
                el.dispatchEvent(new MouseEvent(type, { ...opts, detail: 1 }))
            }
            for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
                el.dispatchEvent(new MouseEvent(type, { ...opts, detail: 2 }))
            }
        })
    }

    // Wait for the folder view to actually RENDER before returning. Opening a
    // folder re-queries the listing, and the row that was just clicked stays
    // mounted through the transition — so without this a caller can assert on
    // the NEW folder's children while the OLD listing is still on screen. It
    // reads as "element not found", and only when the machine is slow enough to
    // lose the race, which is to say in CI rather than locally.
    //
    // Gate on rendered state, NOT waitForURL: this is a client-side route
    // change and fires no `load` event, so waitForURL waits out the full
    // timeout while the app sits there working perfectly — the same trap core's
    // login() helper documents.
    //
    // The toolbar header always renders and carries the CURRENT folder's name
    // (DriveToolbar's `currentLabel` = breadcrumbs.at(-1).name), so it flipping
    // to the folder we just opened is the commit we need. The toolbar mounts
    // once in the package layout, above FrozenSlideStack, so there is exactly
    // one heading and it always reflects the active folder. (The "My Files"
    // breadcrumb is not usable for this: it only renders two levels deep, where
    // there is an ancestor to walk back to.)
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

// Surfaces a drive row by NAME via the search box and returns its (visible)
// locator. The root listing holds ~50 seeded items; a fixture created there
// sorts somewhere in the middle and, after a reload, FlashList may have it
// virtualized off-screen, so a bare `driveItem` (which only matches *visible*
// rows) can't find it. Searching filters the listing to the named item so it's
// reliably on-screen. The caller decides what to do with the row (click,
// right-click, assert) and is responsible for clearing search afterwards if it
// stays on the listing — `openDriveItemViaSearch` does that for the open case.
//
// Use this for ANY first interaction with a freshly-created fixture at the
// large seeded root; plain `driveItem` is fine inside small subfolders.
export async function revealDriveRow(page: Page, name: string): Promise<Locator> {
    await dismissErrorOverlay(page)
    await page.getByPlaceholder('Search in Files').fill(name)
    const row = driveItem(page, name)
    await expect(row).toBeVisible()
    return row
}

// Opens the share dialog of an item from its row's context menu.
export async function openShareDialog(page: Page, name: string): Promise<Locator> {
    const row = await revealDriveRow(page, name)
    await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Share' }).click()
    const dialog = page.getByTestId('share-dialog')
    await expect(dialog).toBeVisible()
    return dialog
}

// Opens (clicks) a drive item by NAME via search, then clears the search so the
// navigated-into folder shows its own listing rather than the filtered results.
export async function openDriveItemViaSearch(page: Page, name: string) {
    const row = await revealDriveRow(page, name)
    // Double-click to open: a single click SELECTS (folders and files alike),
    // which is what makes selection-scoped toolbar actions — Rename, Move,
    // Share — reachable for a folder without a modifier key.
    await row.dblclick()
    await page.getByPlaceholder('Search in Files').clear()
}

// Force list view. View mode is a persisted user preference, so a prior spec
// (some switch to grid) can leak its choice into a later one in the same
// session. Specs that depend on list-only affordances must assert the
// precondition rather than inherit ambient state. Idempotent: clicking when
// already in list view is a no-op.
export async function ensureListView(page: Page): Promise<void> {
    await page.getByTestId('drive-view-list').click()
}

// Drives a drag-and-drop move via react-native-drax. Drax activates a drag on a
// long-press and then tracks pointer movement, so a one-shot Playwright
// dragTo() won't trigger it — we drive the raw mouse by hand.
//
// The flake this avoids: under CPU load a fixed `waitForTimeout` after
// mousedown can elapse in wall-clock before the app's JS thread has even run
// Drax's long-press activation, so the subsequent moves arrive before a drag
// exists and are dropped — the gesture silently no-ops. Instead we wait on the
// floating drag preview (`drive-drag-preview`), the same visible cue the user
// sees once a drag is live: poll-nudging the pointer until it appears proves the
// drag actually activated before we travel to the target. Then we step onto the
// target (Drax re-runs its hit-test per move) and settle before releasing.
//
// Both locators must be visible. Grid cards are the most reliable source/target
// (the whole card is the drag handle and the hit area).
export async function dragItemOnto(page: Page, source: Locator, target: Locator): Promise<void> {
    const from = await source.boundingBox()
    const to = await target.boundingBox()
    if (!from || !to) {
        throw new Error('dragItemOnto: source or target has no bounding box (not visible?)')
    }
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
    const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 }
    const preview = page.getByTestId('drive-drag-preview')

    // Activate the drag and wait until the floating preview exists. Drax keys
    // activation off a CONTINUOUS stream of pointer moves past its touch-slop
    // (~15px) — a single jump can be missed, and a tiny grip source needs the
    // gesture tracked step by step. Under heavy CPU contention the starved JS
    // thread can drop a whole press→move burst, so if the preview hasn't
    // appeared we fully release and re-press (what a user does when a grab
    // doesn't take) rather than hoping more moves on a dead gesture help. The
    // preview's presence is the deterministic "drag is live" signal.
    await expect(async () => {
        if ((await preview.count()) === 0) {
            await page.mouse.up().catch(() => {})
            await page.mouse.move(start.x, start.y)
            await page.mouse.down()
            await page.waitForTimeout(60)
            for (let px = 4; px <= 32; px += 4) {
                await page.mouse.move(start.x + px, start.y + px)
            }
        }
        await expect(preview).toHaveCount(1)
    }).toPass()

    // Travel to the target in steps so Drax re-runs its receiver hit-test along
    // the way; a single jump can land without ever flagging the target.
    const STEPS = 12
    for (let i = 1; i <= STEPS; i++) {
        await page.mouse.move(
            start.x + ((end.x - start.x) * i) / STEPS,
            start.y + ((end.y - start.y) * i) / STEPS
        )
    }

    // Wait for the target to actually report receiving before releasing.
    // FolderDropTarget mounts `drop-target-receiving` while a valid drag hovers
    // it; only one target receives at a time. Releasing before it's set is the
    // drop-misses-narrow-target flake. Each poll nudges OFF the target then back
    // (start.y is away from the target) so Drax re-runs its hit-test even if the
    // previous frame already settled — but the nudge ends ON the target.
    const receiving = page.getByTestId('drop-target-receiving')
    await expect(async () => {
        await page.mouse.move(end.x, start.y)
        await page.mouse.move(end.x, end.y)
        await expect(receiving).toHaveCount(1)
    }).toPass()

    await page.mouse.up()
}

export async function dismissErrorOverlay(page: Page) {
    const dismiss = page.getByRole('button', { name: 'Dismiss error' })
    if ((await dismiss.count()) > 0 && (await dismiss.first().isVisible())) {
        await dismiss
            .first()
            .click()
            .catch(() => {
                /* overlay already gone */
            })
    }
}

export function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// The stub specs need the @tinycld/share-stub package assembled into the
// workspace (it registers a share editor and an open-in-app opener for a fake
// mime type). tests/scripts/scaffold-share-stub.ts writes it at
// <workspaceRoot>/share-stub (sibling of drive/). The CI E2E job runs that
// script; `tinycld-pkg test:e2e` does not, so a local run needs it by hand.
function shareStubInstalled(): boolean {
    // drive/tests/helpers.ts → drive/ → workspace root → share-stub/
    const stubDir = join(import.meta.dirname, '..', '..', 'share-stub')
    return existsSync(stubDir)
}

const SHARE_STUB_MISSING =
    '@tinycld/share-stub not assembled in this workspace (run tests/scripts/scaffold-share-stub.ts)'

// Call inside a test.describe. Locally a missing stub skips the group. On CI
// it fails the group, so a CI that stops scaffolding the stub cannot silently
// drop the coverage. The check is in beforeAll, not at collection time, so
// `playwright test --list` (run by `tinycld-pkg check` without the stub) still
// passes.
export function requireShareStub(): void {
    test.beforeAll(() => {
        if (shareStubInstalled()) return
        if (process.env.CI) throw new Error(SHARE_STUB_MISSING)
        test.skip(true, SHARE_STUB_MISSING)
    })
}

// The clickable column heading rendered by core's DataTableHeader. The
// sortable header cell is a Pressable exposed with accessibilityRole=button
// and label `Sort by <Column>` (e.g. "Sort by Name").
export function sortableHeader(page: Page, label: string): Locator {
    return page.getByRole('button', { name: `Sort by ${label}`, exact: true })
}

// Returns, in DOM order, which of the given fixture names appear as visible
// drive rows. Rows are role=button with accessibilityLabel
// `<name> <owner?> <date>`; we keep a row when its label starts with one of
// the `among` names. Used to assert sort order while ignoring unrelated
// seeded rows in the same folder.
export async function orderedRowNames(page: Page, among: string[]): Promise<string[]> {
    // Rows are labelled clickable regions (aria-label), not buttons — read all
    // visible aria-labelled elements in DOM order and keep the ones we track.
    const labels = await page
        .locator('[aria-label]')
        .filter({ visible: true })
        .evaluateAll(els => els.map(el => el.getAttribute('aria-label') ?? '').filter(Boolean))
    const result: string[] = []
    for (const label of labels) {
        const match = among.find(name => label.startsWith(`${name} `))
        if (match) result.push(match)
    }
    return result
}

// PB sits behind the dev.ts proxy on the test Expo port. /api/* routes
// through to PB transparently — see scripts/dev.ts::isPbPath.
const PB_URL = `http://127.0.0.1:${process.env.E2E_PORT ?? 7200}`

let cachedAuthToken: string | null = null
let cachedUserId: string | null = null

async function authAsTestUser(): Promise<string> {
    if (cachedAuthToken) return cachedAuthToken
    const res = await fetch(`${PB_URL}/api/collections/users/auth-with-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: TEST_USER_USERNAME, password: TEST_USER_PASSWORD }),
    })
    if (!res.ok) {
        throw new Error(`PB auth failed: ${res.status} ${await res.text()}`)
    }
    const { token } = (await res.json()) as { token: string }
    cachedAuthToken = token
    return token
}

// Single-org: there is no org to resolve — the authenticated user id is the
// whole context (drive FKs point straight at users).
async function resolveUserId(token: string): Promise<string> {
    if (cachedUserId) return cachedUserId
    const me = await fetch(`${PB_URL}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: { Authorization: token },
    })
    const meBody = (await me.json()) as { record?: { id: string } }
    const userId = meBody.record?.id
    if (!userId) throw new Error(`auth-refresh returned no user record`)
    cachedUserId = userId
    return cachedUserId
}

export async function authTokenForTestUser(): Promise<string> {
    return authAsTestUser()
}

export async function testUserId(): Promise<string> {
    const token = await authAsTestUser()
    return resolveUserId(token)
}

// Create a drive_items record via the PB REST API. Tests that need a
// fixture file/folder to mutate should create one here so they don't
// race seed reads.
export async function createDriveItem(opts: {
    name: string
    parent?: string
    isFolder?: boolean
}): Promise<{ id: string; name: string }> {
    const token = await authAsTestUser()
    const userId = await resolveUserId(token)
    const res = await fetch(`${PB_URL}/api/collections/drive_items/records`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify({
            created_by: userId,
            parent: opts.parent ?? '',
            name: opts.name,
            is_folder: opts.isFolder ?? false,
            size: 0,
        }),
    })
    if (!res.ok) {
        throw new Error(`Create drive_item failed: ${res.status} ${await res.text()}`)
    }
    const created = (await res.json()) as { id: string; name: string }
    return created
}

export async function findDriveItemByName(opts: {
    name: string
    parent?: string
}): Promise<{ id: string } | null> {
    const token = await authAsTestUser()
    const filter = `name='${opts.name}' && parent='${opts.parent ?? ''}'`
    const res = await fetch(
        `${PB_URL}/api/collections/drive_items/records?filter=${encodeURIComponent(filter)}`,
        { headers: { Authorization: token } }
    )
    if (!res.ok) return null
    const body = (await res.json()) as { items: { id: string }[] }
    return body.items[0] ?? null
}

// Uploads a binary fixture (xlsx / docx / image / etc) as a fresh
// drive_items row owned by the seeded test user. Returns the new
// row id. Use this when a test needs a real file the server-side
// bootstrap (xlsx → Y.Doc, docx → ProseMirror) can chew on — going
// via this REST upload bypasses the blank-doc UI path which can
// race with realtime room mounts under worker contention.
export async function uploadFileAsDriveItem(opts: {
    fixturePath: string
    name: string
    mimeType: string
    parent?: string
}): Promise<{ id: string }> {
    const fs = await import('node:fs')
    const token = await authAsTestUser()
    const userId = await resolveUserId(token)
    const bytes = fs.readFileSync(opts.fixturePath)
    const form = new FormData()
    form.append('name', opts.name)
    form.append('is_folder', 'false')
    form.append('mime_type', opts.mimeType)
    form.append('parent', opts.parent ?? '')
    form.append('created_by', userId)
    form.append('size', String(bytes.length))
    form.append('file', new Blob([new Uint8Array(bytes)], { type: opts.mimeType }), opts.name)
    const res = await fetch(`${PB_URL}/api/collections/drive_items/records`, {
        method: 'POST',
        headers: { Authorization: token },
        body: form,
    })
    if (!res.ok) {
        throw new Error(`Upload drive_item failed: ${res.status} ${await res.text()}`)
    }
    return (await res.json()) as { id: string }
}

// Mints a public share link via the production endpoint
// (/api/drive/share-link, POST). Returns the link record's id and token.
// The share-route public URL is `${origin}/p/drive/share/<token>`.
//
// The endpoint requires PB auth (the owner). Use the test user's token
// (authAsTestUser) — the test user owns every item they create, so the
// owner check inside handleCreateShareLink passes.
export async function createShareLink(opts: {
    itemId: string
    role: 'viewer' | 'commentor' | 'editor'
    expiresAt?: string
}): Promise<{ id: string; token: string; url: string }> {
    const authToken = await authAsTestUser()
    const res = await fetch(`${PB_URL}/api/drive/share-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authToken },
        body: JSON.stringify({
            item_id: opts.itemId,
            role: opts.role,
            expires_at: opts.expiresAt ?? '',
        }),
    })
    if (!res.ok) {
        throw new Error(`Create share link failed: ${res.status} ${await res.text()}`)
    }
    return res.json() as Promise<{ id: string; token: string; url: string }>
}

// Revokes a share link via DELETE /api/drive/share-link/<id>. The endpoint
// flips is_active to false; subsequent visits to /p/drive/share/<token> resolve
// to a PublicShareError(410), which the share screen renders as the
// "Link expired" view.
export async function revokeShareLink(linkId: string): Promise<void> {
    const authToken = await authAsTestUser()
    const res = await fetch(`${PB_URL}/api/drive/share-link/${linkId}`, {
        method: 'DELETE',
        headers: { Authorization: authToken },
    })
    if (!res.ok) {
        throw new Error(`Revoke share link failed: ${res.status} ${await res.text()}`)
    }
}
