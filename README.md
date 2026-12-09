# drive

Cloud file storage, with WebDAV.

A feature package for the [tinycld](https://tinycld.org/) ecosystem. Lives as a standalone git repo alongside the [`tinycld`](https://tinycld.org/) app shell and other sibling feature packages (`contacts`, `mail`, `calendar`, `calc`, `text`, `boards`, `books`, `google-takeout-import`). `@tinycld/core` is the shared runtime/UI library, nested inside the `tinycld` shell repo at `tinycld/core/` and imported as `@tinycld/core`.

## What it does

Stores files for a TinyCld deployment, with per-user folders, sharing, versioning, public links, server-rendered thumbnails, and a native WebDAV mount endpoint at `/dav/drive/` so any OS can mount the drive as a network folder.

User-facing features:

- **Folders and files** — nested hierarchy. Create, rename, move, trash. Drive's own menus have no copy action: Text and Calc copy their documents into a folder through **File → Make a copy**, and the CLI's `cp` copies any file. Their **File → Details** opens Drive at the document's folder (or the user's root for a root item they own, else **Shared with me**) with the document selected and its details panel open.
- **Versioning** — every replacement of a file's bytes creates a `drive_item_versions` row with `version_number` (monotonic per-item), size, mime type, source (`upload` | `user` | `auto` | `system`), an optional label, and the people who edited the document since the previous version (`editors` for accounts, `share_editors` for share-link visitors). Other packages (calc, text) call `POST /api/drive/versions/snapshot` to tag the current bytes as a labeled checkpoint without re-uploading. Documents open in a live editor can also get automatic versions (opt-in, per document or through the org's **Settings → Versions** panel). Restore or download any prior version.
- **Role-based sharing** — per-item shares with `owner` / `editor` / `commentor` / `viewer` roles (a commentor reads and comments but never edits). The share dialog gives people `editor` or `viewer`; `commentor` comes from group grants and public links. When the contacts package is installed, the dialog also suggests contacts who have no account: for each one, `POST /api/drive/share` creates a public link with the picked role (`editor` or `viewer`) and emails its `/p/drive/share/<token>` URL. "Shared with me" lists everything other people have given you access to.
- **Public share links** — 64-hex-character tokenized URLs at `/p/drive/share/<token>` with viewer, commentor, or editor role, optional expiry, download counters, last-accessed timestamps, and an on / off toggle. Turning a link off revokes it; turning it back on issues a new token, so the old URL never works again. Served by a public route so recipients don't need an account. The share dialog's **General access** control makes `viewer` links only (the CLI's `link create --role` can make all three); an email invite to a contact with no account makes a `viewer` or `editor` link (see above). For an active link, the dialog shows a **Link expires** menu (in 7, 30 or 90 days, or never; a new link never expires) and the link's download count and last-opened time.
- **Server-side thumbnails** — generated asynchronously on upload. PDFs, EPUBs, OOXML Office documents, RTF, SVG, HEIC/HEIF photos, and WebP images all render through the pure-Go `omnidoc` library (via `tinycld.org/core/thumbnails`) — the whole pipeline is CGo-free. Plain PNG/JPEG use PocketBase's built-in `?thumb=` query parameter.
- **In-app previews** — the preview modal and its viewers (PDF canvas renderer, image / video / audio players, text and code viewers) live in `@tinycld/core/file-viewer/`. Drive consumes them and lets other packages register custom previewers (e.g. Calc registers itself for `.xlsx`, surfaced as the "Open in Calc" file action).
- **Smart categories** — files are classified into `document`, `spreadsheet`, `pdf`, `image`, `presentation`, `drawing`, `video`, `audio`, `archive`, or `code`, with `folder` for folders and `unknown` for anything else (mapping lives in `@tinycld/core/file-viewer/file-icons.ts`).
- **Starred / Recent / Trash** — per-user state. Soft-delete with restore; trashed items still count toward the storage quota until permanently deleted.
- **Storage quotas** — a per-user ceiling from the core `settings` table at key `storage_limit_bytes` and a deployment-wide ceiling at `org_storage_limit_bytes` (0 = unlimited). Drive declares its storage-bearing collections (`drive_items` + `drive_item_versions`, both sized by `size` and owned by `created_by`) via `quota.RegisterSources`; `core/quota` binds the enforcement hooks, so no write path — REST, WebDAV, or the version endpoints — can route around the limit. `GET /api/drive/storage-usage` returns the caller's and the deployment's usage and the limit; with `?breakdown=users`, an owner or admin also gets per-user usage.
- **Drag-and-drop uploads** — web-only; walks `webkitGetAsEntry` trees so dropping a folder preserves its structure. A persistent upload status bar tracks pending / uploading / done / error per file.
- **Search** — SQLite FTS5 prefix search across file name, description, and extracted text content. Document text extraction (PDF, Office, plain text) runs asynchronously via `core/textextract` and updates the FTS row when finished. The same index backs two surfaces: drive's own `GET /api/drive/search` (the in-view search box, which filters the grid in place) and the `search.Source` drive registers with core's federated `GET /api/search` (`server/search_source.go`), which is what the cross-app search palette and core's `tinycld search` command read. The CLI's `drive search` calls `/api/drive/search` directly and strips the `<mark>` tags itself (`cli/search.go`). The TypeScript adapter (`tinycld/drive/search-adapter.ts`) only handles selecting a palette row — row shaping is server-side.
- **Export to PDF / SVG** — server-side conversion through `omnidoc`. "Export to PDF" and "Export to SVG" appear in the file's row menu and in the preview toolbar (`tinycld/drive/lib/export-pdf-action.tsx` registers both against drive's item-action registry and core's preview-action registry); the CLI exposes the same thing as `drive export --to pdf|svg`. A PDF has no PDF export but is a valid SVG source; SVG output is the first page only.
- **WebDAV mount** — native `/dav/drive/` endpoint (the older `/drive/` still works). Mount from macOS Finder, Windows Explorer, or Linux GNOME / KDE; the drive becomes a network folder with your Drive tree directly at the root. See the in-app help topic `drive:webdav` for per-OS connection steps.
- **Realtime updates** — uploads, renames, and share changes propagate immediately through PocketBase's collection-realtime subscriptions (consumed via `pbtsdb`'s `useLiveQuery`). No custom WebSocket layer.
- **Download** — on web and native (native saves to the cache and opens the share sheet). Individual files stream directly from PocketBase; folders are zipped on demand via a short-lived (60 s) per-folder download token, capped at 10,000 files and 5 GB per archive.
- **Notifications** — when a `drive_shares` row is created and the recipient isn't the creator (i.e. real share, not the bookkeeping owner self-share), the recipient receives a `drive_file_shared` notification through `core/notify`. It opens the shared item (a folder as the folder, a file in the preview), and the recipient can mute it under Settings → Notifications ("Files shared with you", from `notificationTypes` in `manifest.ts`).
- **Audit logging** — every mutation on `drive_items`, `drive_item_state`, and `drive_shares` is recorded by `core/audit`. `drive_items` rows are labeled by their `name` field.
- **Templates** — a file whose name ends in `.tmpl.docx` (Text) or `.tmpl.xlsx` (Calc) is a template. Drive supplies the parts that Text and Calc use: **File → Export as template…** saves a copy with the template name into a folder (through `CopyToFolderDialog`, with a `drive.template_saved` toast), and **New from template…** opens `TemplatePickerDialog`, which lists the matching templates the user can read (`hooks/use-template-items.ts`, `lib/template-naming.ts`).
- **Account offboarding** — drive registers the `created_by` field of `drive_items`, `drive_shares`, `drive_item_versions`, and `drive_share_links` with `offboard.RegisterReassignable` (`server/register.go`). Core's offboarding hands these rows to another user; without that, an account with any drive content could not be deleted.

## Automation rules

Drive contributes triggers and an action to the workflow-rules engine, so users can build "when this happens, do that" rules without writing code. Definitions live in `tinycld/drive/automation.ts`, declared via `automation: { definitions: 'automation' }` in `manifest.ts` plus a `"./automation"` entry in the package's exports map; the Go-side owner resolver and the move-destination relation authorizer live in `server/automation.go` (the move itself is a generic record-op that the engine runs).

**Triggers**

- **`drive:file-added`** — "A file is added". A `drive_items` create, with `ownerField` `created_by`, widened by `fileAddedOwnerResolver` (`server/automation.go`) to everyone who can reach the destination folder — so a personal rule on a shared folder fires for the folder's participants, not only the uploader (a root-level file falls back to its creator). Exposed fields: `name`, `mime_type` (labelled "Type"), `size`, `is_folder` ("Is a folder"), `parent` ("Folder").
- **`drive:mentioned-in-comment`** — "I'm mentioned in a comment". A `comment_mentions` create, with `ownerField` `mentioned_user`. This one is deliberately cross-cutting: `comment_mentions` is shared, so the trigger covers documents, spreadsheets, *and* files in a single rule — which is why text and calc contribute no mention trigger of their own. Exposed fields: `drive_item` ("Document"), `target_collection` ("Comment type").
- **`drive:file-shared`** — "A file is shared with me". A `drive_shares` create; the owner is auto-detected from the `user` (recipient) relation. Exposed fields: `item` ("File"), `role` ("Access level"), `created_by` ("Shared by").
- **`drive:share-link-created`** — "A public link is created". A `drive_share_links` create, with `ownerField` `created_by`. Compliance-oriented, and most useful as a shared (admin-managed) rule — as a personal rule it means "when *I* create a link". Exposed fields: `item` ("File"), `role` ("Access level"), `expires_at` ("Expires"), `created_by` ("Created by").

**Action**

- **`drive:move-to-folder`** — "Move to folder". `kind: 'record-op'`: an update targeting the trigger record that sets `parent` from a `parent` param (labelled "Destination folder"). `drive/server/automation.go` registers a RelationAuthorizer for that param (required — the engine refuses a relation param with no authorizer, so a rule can't move a file into a folder its owner can't write), alongside `fileAddedOwnerResolver`.

The user-facing help topic is `help/rules.md`; see [Automation rules](https://tinycld.org/docs/automation-rules) for the end-user guide, and [package automation](https://tinycld.org/docs/anatomy/automation) for the package-author contract.

## Mounting via WebDAV

The WebDAV endpoint is at **`https://<your-instance>/dav/drive/`** (port 443, same domain as the web UI). Authentication is HTTP Basic using your TinyCld username and password (an app password when two-step verification is on).

The tree mounted at `/drive/` before it moved under `/dav`. That path is an alias: it serves the full protocol, with hrefs under `/drive/`, so a client set up before the move keeps working without a change.

At the WebDAV root, you'll see your Drive's folder tree directly — the root is a synthetic directory over your top-level items.

The handler is `golang.org/x/net/webdav` with `webdav.NewMemLS()`, which advertises DAV class 2 (LOCK / UNLOCK) so macOS Finder mounts read-write. Core also serves the RFC 5785 discovery alias `/.well-known/webdav` (registered once, regardless of mount prefix) and 301-redirects it to the first registered WebDAV source — `/dav/drive/` on a deployment where drive is the only one.

For step-by-step connection instructions on macOS Finder, Windows Explorer, and Linux file managers, see the **`drive:webdav`** help topic inside the app (`/a/help/drive/webdav`, or click any `<HelpIcon topic="drive:webdav" />`). They live there rather than in this README so they update in lockstep with what users actually see in the UI.

## Theory of operations

The short version: every file is a row in `drive_items` with a PocketBase-managed blob attached. Sharing, public links, version history, and per-user state are sibling collections that reference the item by id. A handful of Go hooks on the item collection reconcile the declared size, dedup names, create the owner-share row, and trigger asynchronous text extraction and thumbnail generation; storage ceilings are enforced by `core/quota`'s hooks over the collections drive declares. The WebDAV handler lives in core (`tinycld.org/core/webdav`) and is driven by a `webdav.Source` config drive contributes.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Client (React Native / web)                                         │
│                                                                      │
│   DriveToolbar / DriveSidebar / FolderTree / PreviewModal            │
│   ShareDialog / DetailPanel / DropZone / UploadStatusBar             │
│                       │                                              │
│                       ▼                                              │
│   useDriveState  useDriveMutations  useFileUpload                    │
│                       │                                              │
│                       ▼                                              │
│   pbtsdb useLiveQuery / useMutation (TanStack DB collections)        │
│                       │                                              │
│                       ▼                                              │
│   PocketBase REST + realtime subscriptions ──────┐                   │
└──────────────────────────────────────────────────┼───────────────────┘
                                                   │
┌──────────────────────────────────────────────────┼───────────────────┐
│  Server (Go, PocketBase + tinycld.org/core)      │                   │
│                                                  ▼                   │
│   Collections                                                        │
│     drive_items            ── item rows, with `file` blob            │
│     drive_item_versions    ── snapshots, monotonic version_number    │
│     drive_shares           ── per-user access; role enum             │
│     drive_share_links      ── public links; 64-hex token             │
│     drive_item_state       ── per-user starred / trash / last-viewed │
│     comment_mentions       ── @-mentions; shared with text/calc      │
│     fts_drive_items        ── SQLite FTS5 virtual table              │
│                                                                      │
│   Hooks (register.go, dedup_name.go)                                 │
│     OnRecordCreate(drive_items):  reconcile size → dedup name →      │
│                                   create owner drive_shares (txn)    │
│     OnRecordUpdate(drive_items):  reject moves that form a cycle     │
│     OnRecordAfterCreate(drive_items):  syncFTS, extractText (async), │
│                                        generateThumbnail (async)     │
│     OnRecordAfterUpdate(drive_items):  same                          │
│     OnRecordAfterDelete(drive_items):  remove FTS row                │
│     OnRecordAfterCreate(drive_shares): notify recipient              │
│     OnRecordUpdateRequest(drive_items): close an open editor room    │
│       before a file replacement; refuse one inside a batch request   │
│     OnRecord{Create,Update,Delete}Request(settings):                 │
│       guardDriveSettings (owner/admin only for drive's rows)         │
│     (storage ceilings: core/quota binds the enforcement hooks)       │
│                                                                      │
│   API endpoints (register.go)                                        │
│     GET    /api/drive/search?q=...[&not=...]                         │
│     POST   /api/drive/share                                          │
│     POST   /api/drive/upload-version                                 │
│     POST   /api/drive/versions/restore                               │
│     POST   /api/drive/versions/snapshot                              │
│     GET    /api/drive/items/{id}/file                                │
│     GET    /api/drive/versions/{id}/file                             │
│     GET    /api/drive/versions/{id}/render                           │
│     GET    /api/drive/versions/{id}/diff                             │
│     POST   /api/drive/share-link                                     │
│     DELETE /api/drive/share-link/{id}                                │
│     GET    /api/drive/share-links                                    │
│     GET    /api/drive/share-link/{token}            ── public        │
│     GET    /api/drive/share-link/{token}/file       ── public        │
│     GET    /api/drive/share-link/{token}/thumbnail  ── public        │
│     GET    /api/drive/share-session/attachments/{id} ── public       │
│     POST   /api/drive/share-link/{token}/session     ── public       │
│     POST   /api/drive/share-link/{token}/otp-request ── public       │
│     POST   /api/drive/share-link/{token}/otp-verify  ── public       │
│     POST   /api/drive/download-token                                 │
│     GET    /api/drive/download-folder?token=...                      │
│     POST   /api/drive/export-token                                   │
│     GET    /api/drive/export?token=...                               │
│     GET    /api/drive/storage-usage[?breakdown=users]                │
│                                                                      │
│   WebDAV (served by core/webdav from drive's Source)                 │
│     ANY    /dav/drive  /  /dav/drive/{path...}                       │
│     ANY    /drive  /  /drive/{path...}   (alias, same protocol)      │
│     ANY    /.well-known/webdav → 301 /dav/drive/                     │
└──────────────────────────────────────────────────────────────────────┘
```

### Item create: the three concerns the hook owns

`OnRecordCreate("drive_items")` runs three things in order before delegating to `e.Next()`, then a fourth after:

1. **Size reconciliation** — the client-supplied `size` is untrusted (a forged `size=0` would under-report usage and slip past the quota hooks), so `reconcileDriveItemSize` overwrites it with the true byte length of the staged blob. Fileless creates (folders, blank items) keep their declared size. Drive's hook is bound before `core/quota`'s, so the ceiling is checked against the corrected size — the quota enforcement itself lives in `core/quota`, driven by the sources drive registers (limits come from the `settings` keys `storage_limit_bytes` per user and `org_storage_limit_bytes` deployment-wide; 0 / unset means unlimited).
2. **Name dedup** — `chooseUniqueDriveItemName` probes the `(parent, name)` unique index and, on collision, appends `(1)`, `(2)`, … until it finds a free name. Outside a transaction, the probe and the INSERT run under a per-parent create lock (`createLockFor` in `dedup_name.go`, 64 in-process mutexes sharded by parent id), so concurrent same-name creates in one folder get distinct names. Inside a transaction the lock is not taken, because the transaction already holds the only write connection. The unique index stays as the safety net for writes that bypass this process; such a collision surfaces as a save error to the client.
3. **Persist via `e.Next()`** — the actual INSERT.
4. **Owner share** — `createOwnerShare` inserts a `drive_shares` row with role `owner` in the same transaction. This is a load-bearing invariant: every `drive_item` has at least one `drive_shares` row, and the entire permission system (including the WebDAV adapter) assumes it. Self-shares like this are filtered out of recipient notifications because the recipient is the creator.

### Asynchronous post-create work

After a successful create or update, two jobs run on core's background runner (`background.For(app, "drive")`), so shutdown waits for them to end. Their writes wait in `readonly.WhenWritable` while the server is read-only, and are dropped and logged if the wait ends:

- **Text extraction** (`extract.go` → `core/textextract`) — pulls bytes from the attached file, runs the format-specific extractor (PDF / Office / EPUB / RTF / HTML via `omnidoc`, plain text passthrough, plus any package-registered handlers), and writes the result into `fts_drive_items.content` via `updateFTSContent`. Failures log a warning but don't fail the request — the file is searchable by name and description even if content extraction breaks.
- **Thumbnail generation** (`thumbnails.go` → `core/thumbnails`) — an upload gets a thumbnail only for mimes the core thumbnail package can render (PDF / EPUB / OOXML Word / Excel / PowerPoint / RTF / SVG / HEIC / HEIF / WebP). An editor document (a row with `thumb_region_hash` set) gets a text preview from `textpreview` instead, for any mime. Upload rendering is pure Go via `omnidoc`, which is safe to run concurrently — there is no global render mutex — and writes a JPEG. The thumbnail is stored on `drive_items.thumbnail`.

Both effectively run as eventual consistency: clients see the item appear immediately, the FTS row catches up when extraction finishes (typically <1 s for small docs, longer for large PDFs), and the thumbnail materializes when generation finishes.

### Sharing model

`drive_shares` has columns `(item, user, group, role, created_by)` — `user` and `created_by` are relations straight to `users`; `group` is a relation to core's `groups`. A row is one of three kinds: **direct** (`user` set, `group` empty), a **grant** (`user` empty, `group` set — "share this file with a group"), or **derived** (both set). Drive registers `drive_shares` with core's `groups.RegisterGrantTable` (`server/register.go`), so core expands a grant into one derived row per group member inside the same transaction and keeps them in step as membership changes; every access rule tests `user`, so a derived row grants access exactly like a direct one. A group can never be granted `owner`. Roles are exactly:

- **`owner`** — full control. Created automatically by the item-create hook.
- **`editor`** — write access (rename, move, upload new version).
- **`commentor`** — read and comment, never edit.
- **`viewer`** — read-only.

Owners are not assignable through the share dialog UI — the only way to become an owner is to create the item. The Go-side read/write/delete predicates live once in core's `driveshare` package (`tinycld.org/core/driveshare`), shared with text and calc: `Role.CanWrite()` is true for owner and editor only, and every error path fails closed.

The collections' PocketBase access rules (currently settled by migrations `1782100000_restore_guest_clause_and_settle_commentor.js`, `2040000002_group_grants_on_shares.js`, `2040000003_version_history_fields.js` (guards on `drive_item_versions` create and update) and `2040000030_drive_attached_files.js` (an item with `attached_to` set is also readable by whoever can view that document, only an editor of the document may attach to it, and `attached_to` never changes); every rule of `drive_items`, `drive_item_versions`, `drive_share_links`, `drive_shares` and `drive_item_state` requires `@request.auth.id != ""`) let the item's creator or any share-holder read an item, restrict updates to the creator or a share-holder with role `editor` / `owner`, and restrict delete to the creator. `drive_shares` rows themselves are managed by the item's creator (recipients may delete — i.e. leave — their own share). `POST /api/drive/share` (creator only) creates direct `editor` / `viewer` rows for recipients with an account and emails each an invite; a recipient with only an email address gets a new public link with the picked role instead, and the email carries its `/p/drive/share/<token>` URL. Server endpoints that act on items (`upload-version` and `restore-version`, which need write access, and the folder-download token, which needs read access) go through `resolveItemAndUser`, which loads the item and checks the caller's access via `driveshare.CheckWrite` / `driveshare.CheckReadItem`.

### Public share links

A `drive_share_links` row is the entire public-link state: `(item, role, token, expires_at, is_active, download_count, day_download_count, download_day, last_accessed_at, created_by)`. Tokens are 32 random bytes hex-encoded — 64 characters of `[0-9a-f]`, with a `UNIQUE` index. The token is generated at create time and never changes. A link is revoked by setting `is_active = false`; the row stays for its counters. The share dialog (`hooks/useShareLink.ts`) does this with a pbtsdb update on the `drive_share_links` collection; the CLI's `link revoke` calls `DELETE /api/drive/share-link/{id}`, which makes the same change. Neither sets `is_active` back to `true` — turning public access on again in the share dialog calls `POST /api/drive/share-link`, which creates a new row with a fresh token. The dialog sets `expires_at` with a collection update too (empty means never). Collection access rules require **owner** role on the underlying item for any CRUD on the link — editors of a file cannot create or revoke its public links. The rules cannot limit which fields a write changes, so `share_link_guard.go` does: a REST update by the owner may change only `expires_at`, `role`, and `is_active` from `true` to `false`; any other change gets a 400. A REST create gets a server-generated token and zero counters, whatever the request sent. Superuser requests and Go `app.Save` calls do not pass through these guards.

The public endpoints refuse an inactive link or one past `expires_at` with `410 Gone`. A file download through `.../file` (not a `HEAD`, and not a `Range` request that starts after byte 0) increments `download_count` and the per-UTC-day `day_download_count` / `download_day` pair, and stamps `last_accessed_at`; a metadata fetch only stamps `last_accessed_at`. Each is one targeted SQL `UPDATE` (`share_link_counters.go`), so no realtime event carries the new values; `useShareLink` reloads the collection when the dialog opens. The same `UPDATE` enforces the optional lifetime and per-day download ceilings from core's `sharequota.Limits` (0 = unlimited, the default): over the lifetime ceiling the download gets `410`, over the daily one `429` with `Retry-After` until UTC midnight.

Public endpoints (`/api/drive/share-link/{token}`, `.../file`, `.../thumbnail`, and `POST .../session`) sit behind an in-process IP-based rate limiter (`publicShareLimiter`, 60 requests per minute per source IP) shared across all four endpoints; the OTP endpoints (`POST .../otp-request`, `.../otp-verify`) use the stricter `otpLimiter` (10 per minute per IP). `GET /api/drive/share-session/attachments/{id}` (images inserted into a shared document, with the share session as the credential) has its own `shareAttachmentLimiter` (600 per minute per IP), because a document's images load on every render. `X-Forwarded-For` is honored when present so the limiter sees the real client behind a reverse proxy.

### Search

`fts_drive_items` is a SQLite FTS5 virtual table with columns `(record_id, name, description, content)`. The first three are synced eagerly from the corresponding `drive_items` columns inside the after-create / after-update hook (via `syncDriveItemToFTS`). `content` is filled asynchronously by `extractAndIndexDriveItem` once the extractor finishes.

`handleDriveSearch` builds a parameterized FTS5 `MATCH` query, joins through `drive_shares` to enforce per-user access (a `drive_shares` row with `user` equal to the caller's id must exist for the row to be returned — the owner self-share covers the creator's own items), and returns `snippet(..., '<mark>', '</mark>', '...', 30)` for client-side highlighting. Special FTS5 syntax characters (`:`, `*`, `^`, etc.) are stripped from user input before the MATCH so users can't accidentally write invalid queries. Each remaining word becomes a prefix term (`"term"*`), so search-as-you-type matches partial words. The optional `not` parameter adds `NOT "term"*` for each excluded word (an exclude-only query returns nothing). A query shorter than 2 characters returns nothing, and so does any query from a suspended account. Items the caller has trashed, and everything under a folder they trashed, are left out (`trashedByUserCTE`).

`server/search_source.go` registers a `search.Source` (`Slug: "drive"`, scope `drive:read`, `Order` mirroring `nav.order`) with core's federated `GET /api/search`, so drive rows show up in the cross-app search palette (`/` in the app, scoped with a `drive:` chip) and in core's `tinycld search` command (drive's own `tinycld drive search` uses `/api/drive/search` instead). It calls the same `searchDriveItems` the in-app route uses and maps each hit to a normalized `search.Row` (title, description as subtitle, `updated` as meta, plus `is_folder` / `mime_type` / `size` fields for icon choice and scripted filtering). The FTS `<mark>` snippet is deliberately dropped there — a CLI would have to strip markup sent purely for the web. The client-side adapter, `tinycld/drive/search-adapter.ts`, only implements `onSelect`: it pushes `?file=<id>&preview=1`, which `usePreviewUrlSync` hydrates into the open preview.

### Export (PDF / SVG)

`endpoints_export.go` converts a file to PDF or SVG on the server and streams the result as a download. It reuses the folder-download token shape (see below): an authenticated `POST /api/drive/export-token` with `{item, to}` (`to` defaults to `pdf`; `svg` is the only other target) runs the read-access check via `resolveItemAndUser`, refuses folders, fileless items, PNG and JPEG images (`exportInputFormat`; any other type goes to `omnidoc.CanConvert`), and items already in the target format (`ErrSameFormat` → "item is already a PDF"), then mints a single-use 60-second token. The unauthenticated `GET /api/drive/export?token=...` consumes it, reads the blob (capped at 50 MB), renders through `omnidoc`, and sets `Content-Disposition` to the item name with its extension swapped for the target. A PDF is a valid *input* for SVG export; SVG output is the first page only, since one SVG file has no pagination. The client actions (`tinycld/drive/lib/export-pdf-action.tsx` → `export-pdf.ts`) gate visibility with `canExport(mime, target)` over a fixed `EXPORTABLE` MIME set, which leaves out all images; the server re-checks independently.

### Thumbnails

`core/thumbnails.CanGenerate(mimeType)` says yes for:

- `application/pdf`
- `application/epub+zip`
- The OOXML Office types (`.docx`, `.xlsx`, `.pptx`) — legacy binary Office (`.doc`, `.xls`, `.ppt`) is deliberately unsupported since the omnidoc migration
- `application/rtf`, `text/rtf`
- `image/svg+xml`
- `image/heic`, `image/heif` — the `-sequence` variants are deliberately *excluded* (omnidoc decodes HEIF stills only, so claiming them would fail every render)
- `image/webp` (still; animated WebP is refused by the decoder)

`omnidoc` renders the first page straight to a JPEG (quality 85) fitted within the target box, reading the storage blob into memory (capped at 50 MB) with no temp files (the editor text preview does write one temp JPEG, which it removes). The whole path is pure Go — HEIF decoding included, which is what retired the last CGo dependency.

Raster input (HEIC, WebP) pins the DPI ceiling to 72 (1:1) so a photo smaller than the box is never upscaled into blur. Documents and SVG render at up to 300 DPI, since re-rendering vector geometry larger sharpens rather than blurs.

Plain `image/png`, `image/jpeg`, and `image/gif` are *not* in either list — PocketBase's built-in `?thumb=` query parameter serves on-demand thumbnails for them directly off the original file, so we don't pre-render those.

The thumbnail field is set on a *re-fetched* `drive_items` record (not the one the hook received) to avoid clobbering other concurrent writes. Skip-if-current logic compares the thumbnail's source filename to the original file's filename so a re-uploaded file regenerates but a touch-only update doesn't. An editor document compares `thumb_region_hash` instead, so its preview regenerates only when the visible region changes.

### WebDAV

The protocol server lives in core (`tinycld.org/core/webdav`): its `FileSystem` implements `webdav.FileSystem` over any PocketBase collection shaped as a tree, and drive contributes a `webdav.Source` (register.go's `webDAVSource`) mapping `drive_items`' fields plus three hooks (`driveWebDAVHooks`): `BeforeOverwrite` snapshots the outgoing blob so a WebDAV PUT gets the same version history as a UI upload, `BeforeRead` flushes a live editor room (`realtime.FlushItem`) so a DAV read sees the editor's latest edits, and `GuardWrite` runs a PUT through `realtime.WriteItem`, which closes an open editor room first so its next save cannot overwrite the new file. The path layout is `/dav/drive/<segments...>`, and the same tree answers at `/drive/<segments...>` (an alias, with hrefs under `/drive/`). The root is a *synthetic* directory with no `drive_items` row. Underneath, every segment maps to a `drive_items` record by `(parent, name)`.

The flow per request:

1. The route middleware calls `davauth.Authenticate` (HTTP Basic, email or username + password), which `bcrypt`-compares against the `users` collection. Failure returns 401 with `WWW-Authenticate: Basic realm="TinyCld WebDAV"`, and repeated failures from one source are refused before spending bcrypt (`davauth.TooManyFailures`).
2. The authenticated user is stashed in the request context under `userKey`. FileSystem methods retrieve it via `userFromContext` — they never re-authenticate.
3. `resolveContext` reads the user off the context and parses the path into segments; per-operation authorization then evaluates `drive_items`' own PocketBase collection rules (list/view/create/update/delete), so WebDAV grants exactly what the REST API and the web UI grant. A denied read is masked as "not found" rather than 403, so an unreadable path's existence doesn't leak.

`webdav.NewMemLS()` is used for the lock system, which is enough to advertise DAV class 2; macOS Finder requires class 2 to mount read-write. Locks are in-memory and per-process, which is fine for a single-instance deployment — clustered deployments would need a shared lock backend.

WebDAV deletes go to the trash, not the void: drive's `Source` carries a `Trash` binding (the `webdav.TrashConfig` on `webDAVSource` in `server/register.go`), so `RemoveAll` stamps the caller's `drive_item_state` row with `trashed_at` instead of deleting the `drive_items` record. That is the same write the web UI's trash action performs, so a file removed from Finder or Explorer is restorable from the Trash screen, and trashed items disappear from that user's DAV listing. Only a source with no trash binding destroys the record outright.

Deployments can restrict WebDAV further with server-side TypeScript: `webdavHook({...})` in a `pb-hooks/*.pb.ts` file registers `beforeWrite`, `beforeDelete`, `beforeMove` (throw to reject), `canRead` (return `false` to hide an entry), and `filterList` (return the names to keep). The hooks run after Go's own authorization and can only take access away. `pb-hooks/drive.pb.ts` documents the event shapes; the user-facing topic is `help/webdav-hooks.md`.

### Reads and writes of a document open in an editor

Text and Calc documents are edited in core's realtime rooms, which write `drive_items.file` on a debounce. So the file endpoints (`/api/drive/items/{id}/file`, the public `.../share-link/{token}/file` except `HEAD`, export, a version diff with `?against=current`, and `versions/snapshot`) call `flushItemForRead` first: it runs `realtime.FlushItem`, which writes the room's state to `drive_items.file`, then reloads the record. A REST update that replaces the file goes through `guardFileUpdateRequest` (an `OnRecordUpdateRequest` hook in `endpoints_file.go`), which closes the room before the write and refuses a file replacement inside a batch request.

### Versioning

`snapshotCurrentFile` is the single entry point for creating a version row, called from `handleUploadVersion`, `handleRestoreVersion`, `handleSnapshotVersion`, the WebDAV `BeforeOverwrite` hook (`driveWebDAVHooks` in `register.go`), and the automatic-version listener (`handleEditCheckpoint` in `auto_versions.go`). It:

1. Reads the *current* file's bytes off the `drive_items` record's attached file.
2. Inside an `app.RunInTransaction`, queries `MAX(version_number) FROM drive_item_versions WHERE item = ?` and assigns `result.Max + 1`.
3. Inserts the `drive_item_versions` row with the current bytes, size, mime type, the calling user's id as `created_by`, a caller-supplied `label`, a `source` of `upload`, `user`, `auto`, or `system`, and the editors since the previous version (`editors` user ids and `share_editors` share-visitor names, from `snapshotOpts.Editors`).

The four `source` values let the UI distinguish how a version came into being:

- **`upload`** — user replaced the file via "Upload new version" in the selection toolbar, or a WebDAV PUT overwrote it. Label is empty.
- **`user`** — user explicitly snapshotted the current bytes with a description, typically from a host package's "Save version" menu item. Label is whatever the user typed (trimmed and capped at 500 chars). A restore also writes one of these, labeled "Restored from …" (`version_labels.go`).
- **`auto`** — an automatic version (see below), or the copy of the current state that a restore takes before it overwrites the file.
- **`system`** — still a valid value of the field, but no code path writes it now. Older restores took their hidden safety copy with this source. The Detail panel's version list hides these rows — `useVersionHistory` filters with `inArray(v.source, VISIBLE_SOURCES)`, where `VISIBLE_SOURCES` is `['upload', 'user', 'auto']` — and the retention job deletes them after 30 days.

**Automatic versions** are opt-in. Core's realtime rooms fire an edit checkpoint after an idle period and when the last editor leaves; drive listens through `editcheckpoint.Register` (`register.go`) and `handleEditCheckpoint` (`auto_versions.go`) flushes the live room, then snapshots the file as an `auto` version owned by the file's owner, with the editors since the previous version. `autoVersionsOn` (`auto_versions_policy.go`) decides per document: the item's `auto_versions` field (`on` / `off`) wins, and an empty value follows the org setting (`settings` row with app `drive`, key `auto_versions_default`), which owners and admins change in the `settings/versions` panel declared in `manifest.ts`. `guardDriveSettings` (`settings_guard.go`) refuses writes to drive's `settings` rows from other roles. A checkpoint is skipped (and logged) when the server is read-only or the owner is over the storage limit.

**Retention** — a daily cron job (`drive_version_retention` in `register.go`, `version_retention.go`) keeps uploads, `user` versions, and every labeled version forever. Unlabeled `auto` versions are all kept for 7 days, then thinned to the newest one per day up to 90 days, and to the newest one per ISO week after that; a pruned version hands its editors on to the next surviving version.

Version-number assignment in a transaction guarantees monotonicity even under concurrent uploads; the upper layer doesn't need to retry.

`handleSnapshotVersion` is the cheap path used by packages whose content already lives in the `drive_items` file (calc spreadsheets, text documents). It takes JSON `{item, label}`, validates write access via `resolveItemAndUser`, refuses items with no attached file (`422`, "nothing to snapshot — file is empty"), flushes a live editor room into `drive_items.file` (`flushItemForRead`) so the version holds the latest edits, and snapshots that file. No file payload crosses the wire.

`handleRestoreVersion` first snapshots the current file as a visible `auto` version (after a live room's final save, so it holds the editors' last edits) so restore is itself reversible, then copies the chosen version's bytes back onto `drive_items.file` and updates the item's size and mime type accordingly. It then snapshots the restored state as a `user` version labeled "Restored from …", so the timeline shows where the current state came from. Storage quota is pre-checked on the size delta before the restore proceeds (`core/quota`'s record hooks remain the authoritative enforcement).

PocketBase renames the on-disk blob to a fresh hash on every save, so the prior version of `drive_items.file` is still on disk until PB's cleanup pass — even if a flush goes wrong, the bytes are recoverable. Permanent delete of an item removes every version row with it.

### File viewer registry

The "Open in Calc" / "Open in Text" actions on a file in Drive aren't defined in drive — the consuming packages contribute them at module-load time to two registries. `registerPreviewAction(...)` (`@tinycld/core/file-viewer/preview-action-registry`) adds the preview-toolbar button: `PreviewModal` renders each action whose optional `isApplicable(source)` returns true (no predicate means always). `registerDriveItemAction(...)` (drive's `lib/item-actions-registry.ts`, e.g. calc's `lib/open-in-calc-drive-action.tsx` and text's `lib/open-in-text-drive-action.tsx`) adds the row-menu entry; an action flagged `isOpener` whose `isApplicable(item)` is true is also what a tap or double-click runs (`lib/resolve-open-action.ts`), with the preview modal as the fallback. This is why a fresh Drive install with no other packages linked has no "Open in X" actions but still shows generic previews — drive itself doesn't bundle any.

Drive registers three ids itself: `drive.save` (lets other packages push a generated file into Drive) in `lib/save-to-drive-action.tsx` against the preview-action registry, and `drive.exportPdf` / `drive.exportSvg` in `lib/export-pdf-action.tsx` against both the preview-action registry and drive's own item-action registry (`lib/item-actions-registry.ts`), so each export shows in the preview toolbar and the row menu.

### Folder download

Folder downloads work via a two-step token flow because a streaming zip response wants to be a `GET` (so browsers download it natively) but the authorization wants to be a `POST` (so credentials don't end up in URL bars and history). `POST /api/drive/download-token` validates access through `resolveItemAndUser`, generates a 32-byte hex token, stores `(folderID, expiresAt)` in an in-process map with a 60-second TTL, and returns the token + URL. The client immediately requests `GET /api/drive/download-folder?token=...`, which looks the token up (single-use — it's deleted on first fetch), walks the folder tree, and streams a zip of every file underneath, capped at 10,000 files and 5 GB total.

The token map is in-process (`token_store.go`); expired tokens are dropped when a new token is issued, so no sweeper goroutine is needed. Restarting the server invalidates all in-flight download tokens; the client gracefully re-requests a new one on next click.

### Notifications and audit

`OnRecordAfterCreateSuccess("drive_shares")` fires a `drive_file_shared` notification through `core/notify` when the recipient (`user`) differs from the creator (`created_by`) — both are user ids. Owner self-shares — created by the item-create hook — match `userID == createdBy` and are skipped, so users don't get a notification every time they upload one of their own files. The notification links to the shared item: `/a/drive/folder/<id>` for a folder, `/a/drive?file=<id>&preview=1` for a file (`sharedItemURL` in `server/register.go`). Its type is declared in the manifest's `notificationTypes`, so Settings → Notifications has a switch for it, and `tests/notification-types.test.ts` checks that every type the server sends is declared.

`audit.RegisterCollection` is called for `drive_items`, `drive_item_state`, and `drive_shares`. Labels for `drive_items` use the `name` field; the other two need no customization.

## Platform support

| Feature                              | Web | iPad |
|--------------------------------------|-----|------|
| Browse / open / preview files        | ✅  | ✅   |
| Folder navigation (sidebar tree)     | ✅  | ✅   |
| Upload                               | ✅  | ✅ (Photos / Files pickers) |
| Drag-and-drop upload                 | ✅  | n/a  |
| Folder drag-and-drop                 | ✅  | n/a  |
| Download (file or folder zip)        | ✅  | ✅ (share sheet) |
| Rename / move / trash                | ✅  | ✅   |
| Share with other users               | ✅  | ✅   |
| Public share links                   | ✅  | ✅   |
| Version history (view / restore)     | ✅  | ✅   |
| Search                               | ✅  | ✅   |
| WebDAV mount                         | OS-native (Finder / Explorer / Nautilus) | — |
| Realtime updates                     | ✅  | ✅   |

iPhone (small phone screens) isn't supported yet.

## Server package layout

```
server/
    register.go                Register -> registerShared — hooks, API endpoints,
                               quota sources, the core/webdav Source
    permissions.go             createOwnerShare (the read/write/delete predicates
                               live in core/driveshare)
    dedup_name.go              (parent, name) collision → "name (N)"
    storage_limits.go          per-user / deployment usage queries + settings
                               limit lookup (pre-flight checks; core/quota enforces)
    storage.go                 blob read/write helpers, size reconciliation
    items.go                   folder-depth bound + move-cycle check
    extract.go                 textextract → fts_drive_items.content
    thumbnails.go              core/thumbnails → drive_items.thumbnail
    search.go                  /api/drive/search (FTS5)
    search_source.go           search.Source for core's federated /api/search
    oauth_scopes.go            drive:read / drive:write scopes + the collections
                               and endpoints they govern (oauth.RegisterPackage)
    automation.go              workflow-rules owner resolver + move-to-folder
                               destination authorizer
    versions.go                snapshotCurrentFile (txn, monotonic version_number)
    version_labels.go          "Restored from …" label for the version a restore adds
    version_retention.go       daily pruning of automatic and hidden versions
    auto_versions.go           edit-checkpoint listener → automatic versions
    auto_versions_policy.go    per-document / org-setting opt-in for automatic versions
    settings_guard.go          owner/admin-only writes to drive's settings rows
    token_store.go             single-use, short-lived URL tokens (download / export)
    endpoints_file.go          stable file endpoints by record id (items, versions)
    endpoints_version_html.go  read-only render and diff of a version (versionhooks)
    endpoints_share.go         /api/drive/share + invite emails
    share_invite_email.go      invite email body (HTML-escapes every user value)
    endpoints_public_share.go  share-link create/list/delete + public token endpoints
    share_link_counters.go     targeted UPDATEs for share-link download / access counters
    share_link_guard.go        REST create / update guards on drive_share_links fields
    endpoints_share_session.go anonymous share sessions for public links
    endpoints_share_attachment.go  images in a shared document, for share-session visitors
    endpoints_share_otp.go     email-verified guest provisioning (OTP) for links
    endpoints_download.go      folder-download token flow (POST then GET)
    endpoints_export.go        PDF / SVG convert-and-download token flow
    bindings.go                $drive.* JS binding for server-side TS hooks
    api/                       HTTP payload contract (manifest `payloads`): one struct
                               per request/response, emitted as
                               @tinycld/app-generated/drive-api; the CLI imports it
```

The WebDAV protocol server itself (FileSystem, auth, path parsing) lives in core at `tinycld/core/server/webdav/`; drive only supplies its `webdav.Source`.

Go module: `tinycld.org/packages/drive`. Imports `tinycld.org/core/{approutes,appstate,audit,automation,background,coreserver,driveshare,editcheckpoint,groups,guestauth,logging,mailer,notify,oauth,offboard,previewqueue,quota,ratelimit,readonly,realtime,search,sharelink,sharequota,textextract,thumbnails,useraccount,usernames,versionhooks,webdav}` (`go.mod` requires `tinycld.org/core v0.0.0` with no `replace`; core resolves through a generated, gitignored `go.work` — this repo's `server/go.work` for a standalone `go build` / `go test`, the app shell's `server/go.work` for the assembled build) (`grep -rho 'tinycld.org/core/[a-z]*' $(ls server/*.go | grep -v _test.go) | sort -u` is the source of truth; tests also import `authfactor` and `rlstest`).

## Client package layout

```
manifest.ts            package manifest — repo root (keys listed under Package anatomy)
tinycld/drive/
    sidebar.tsx        sections (My Files / Shared with me / Recent / Starred / Trash) + folder tree
                       + "Connect a device" (opens the drive:webdav help) + "Help" + storage bar
    provider.tsx       mounts SaveToDriveDialog; imports the modules that register the
                       save-to-drive and Export to PDF / SVG actions
    collections.ts     drive_items / drive_shares / drive_item_state /
                       drive_item_versions / drive_share_links pbtsdb registration
    types.ts           DriveSchema (merged into MergedSchema)
    types/
        react-native-web.d.ts  types the react-native-web `dataSet` prop (marquee hit-test)
    seed.ts            sample data
    automation.ts      workflow-rules trigger + action definitions
    search-adapter.ts  palette row selection (row shaping is server-side)
    notify-events.ts   toast policy for drive's notify events (save / template saved)
    screens/
        _layout.tsx            route layout: mounts the Drive providers, toolbar,
                               DropZone, DetailPanel, PreviewModal, and dialogs
                               around every screen; on focus it applies a details
                               request from another package (useApplyRequestedDetails)
        index.tsx              section view (My Files / Shared / Recent / Starred / Trash)
        recent.tsx             recent-files view
        [...path].tsx          deep-link folder view by path
        history/[itemId].tsx   full-screen version history (VersionHistoryScreen)
    settings/
        versions.tsx           org setting: automatic versions on by default
    public-screens/
        share/[token].tsx      public-share landing page (/p/drive/share/<token>)
    components/
        DriveToolbar           breadcrumbs, search, primary actions (core ResponsiveToolbar:
                               actions fold into a More menu at narrow widths);
                               on native, Upload opens UploadSheet (Photos & videos / File)
        DriveContextMenu       right-click / long-press actions on a file or folder
        DriveItemMenuButton    per-row "..." menu (same actions)
        DraggableDriveItem, FolderDropTarget   drag-and-drop move
        MarqueeContainer, MarqueeOverlay       drag-a-box selection
        DropZone               web-only drag-and-drop, walks webkit FS entries
        UploadButton, UploadStatusBar, UploadingGridCard, UploadingListRow
        DriveDragScrollView    scroll view that auto-scrolls while a drag is at its edge
        PreviewModal           file viewer (consumes core's file-viewer registry)
        Thumbnail              renders drive_items.thumbnail or category icon fallback
        ShareDialog            per-user and group shares + public link controls
                               (the public link goes through hooks/useShareLink.ts)
        ShareLinkSettings      public link expiry menu + download count / last opened
        ShareDialogConnected   self-contained share dialog (loads its own data)
                               — usable from outside the Drive screen tree
                               (text and calc File menus)
        DetailPanel            details / versions / activity tabs
        ChooseFolderDialog     "Move to..." picker
        CopyToFolderDialog     "Copy to..." picker
        TemplatePickerDialog   new-from-template picker
        NoFilePanel            empty-state panel (upload / new / template shortcuts)
        SaveToDriveDialog      cross-package "save this file to Drive"
        file-icons.ts          re-exports from @tinycld/core/file-viewer/file-icons
        version-history/       VersionHistoryScreen (list, preview, compare, rename,
                               restore); text also mounts it on its own route
    hooks/
        useDrive.tsx           top-level state (active section, current folder,
                               breadcrumbs); also exports useDriveState (the
                               provider-bound variant that wires to URL params)
        useDriveMutations.ts   create folder, rename, move, star, trash, restore,
                               download, share CRUD (copy is lib/copy-drive-item.ts;
                               public links are in useShareLink.ts)
        useShareLink.ts        an item's active public link: create (POST
                               /api/drive/share-link), then revoke (is_active =
                               false) and expiry (expires_at) as collection updates
        useFileUpload.ts       upload pipeline + folder-tree handling
        useUploadPlaceholders.ts  optimistic upload rows in the current view
        useVersionHistory.ts   list + restore versions
        useVersionHistoryScreen.ts, useVersionHtml.ts, useVersionLabelEditor.ts
                               state, rendered preview / diff, and label edit of
                               the version history screen
        useSaveDriveVersion.ts POST /api/drive/versions/snapshot (labeled version)
        useAutoVersions.ts     per-item and org-default automatic-versions setting
        useDriveSearch.ts      /api/drive/search hook
        usePreviewUrlSync.ts   two-way `?file=&preview=1` <-> preview store sync
                               (browser back/forward drives the preview)
        useDriveShortcuts.ts, useFileSelection.ts, useMarqueeSelection.ts
        useDriveItemActions.tsx
        use-drive-item-file-actions.ts  File-menu actions for text and calc (rename,
                               make a copy, export as template, trash, File → Details)
        use-folder-tree-query.ts  sidebar folder tree (export: useFolderTreeQuery)
        use-share-data.ts      collection-agnostic share data hook used by
                               ShareDialogConnected
        use-item-group-grants.ts  group grants on an item (core GroupShareSection)
        use-template-items.ts  template files for new-from-template
        useDriveItems.ts       on-demand drive_items queries for the current view
        useDriveNavigation.ts, useDriveRows.ts, useOpenDriveItem.ts, useDoubleClick.ts
        useCanWriteItem.ts     client mirror of the write rule (hides actions)
        useDetailPanelPresentation.ts  detail panel beside or over the listing
        useTotalStorage.ts     /api/drive/storage-usage for the sidebar storage bar
    lib/
        copy-drive-item.ts     copy one file (not a folder): fetch the bytes, upload a new item
        item-actions-registry.ts  row-menu action registry ("Open in X" openers, exports)
        template-naming.ts     derive default names for new-from-template items
        export-pdf.ts, export-pdf-action.tsx   "Export to PDF" / "Export to SVG" actions
        save-to-drive.ts, save-to-drive-action.tsx, upload-to-drive.ts
        share-routing.ts       public-link vs in-app share URL routing
        share-roles.ts         role options for group grants (never owner)
        share-attachment-url.ts  image URLs in a shared document for share visitors
        item-file-url.ts, file-url.ts  stable file endpoint URLs / preview sources
        version-history-href.ts, version-groups.ts, compare-mode.ts
                               history route, day groups, compare mode
        dnd.ts, marquee.ts, selection-gesture.ts  pure drag / selection rules
        resolve-open-action.ts which registered app opens a file
        item-name-schema.ts, deduplicate-name.ts, notify-write-failed.ts, color-alpha.ts
    stores/
        upload-store.ts        zustand: uploading-files list (status + progress)
        drive-ui-store.ts      zustand: shared UI state (dialogs, view mode, preview item);
                               requestDetails / applyRequestedDetails carry File → Details
                               from text and calc to the details panel
        copy-dialog-store.ts   zustand: "Copy to..." dialog target
        drive-snapshot-store.ts  useSyncExternalStore bridge so overlay-layer menus and
                               the detail drawer can read Drive state outside its provider
        save-to-drive-store.ts zustand: cross-package save-to-drive dialog
```

## Command line

Drive contributes a `drive` command group to the `tinycld` binary — a Go CLI the server cross-compiles and hands out from **Settings → About**. The source lives in this repo at `cli/`, declared through a `cli` block in `manifest.ts` naming the Go package and module. The OAuth scopes the commands need (`drive:read` and `drive:write`) are not in the manifest — they are registered from the Go server via `oauth.RegisterPackage` in `server/oauth_scopes.go`, which also pins the collections and endpoints each scope governs.

| Group | Commands |
|-------|----------|
| Browsing | `ls`, `tree`, `search`, `cat` |
| Transfer | `get`, `put`, `export` |
| Organizing | `mkdir`, `mv`, `cp`, `rm`, `trash`, `restore` |
| Sharing | `share`, `link create`, `link list`, `link revoke` |
| History and usage | `versions`, `usage` |

Every path argument also accepts `id:<record-id>`, so a script that already holds a record id doesn't have to reconstruct its path. A `get` on a folder downloads it as a zip. `export` converts a document to PDF (the default) or SVG via `--to pdf|svg`; a PDF can be exported to SVG. Both `get` and `export` prompt before overwriting an existing local file — `--yes` skips the prompt for scripts (`cli/get.go`, `cli/export.go`).

See [the command line tool](https://tinycld.org/docs/command-line-tool) for setup and authentication, the [full CLI reference](https://tinycld.org/docs/reference/cli-reference) for every flag, and the in-app help topic `help/command-line.md`.

## Development

```sh
# Assemble a workspace with the app shell (+ core) and this package as members
mkdir ~/code/tinycld && cd ~/code/tinycld
npx @tinycld/bootstrap@latest --assemble-only --with drive

# Install once, at the workspace root (never inside a member) — postinstall
# links the members and runs the generator
pnpm install

# Run the full stack from the app shell
cd tinycld
pnpm run dev
```

## Standalone checks

Checks run from inside this member through the `tinycld-pkg` CLI (`@tinycld/package-scripts`, nested in the app shell repo). Biome and TypeScript resolve from the app shell — its tsconfig pulls in `expo`'s base config, `uniwind` type augments, and the live `~/types/pbSchema` generated from PocketBase, none of which a bare invocation in this package can see. Biome's canonical config is `tinycld/biome.json` and applies to every member (there is no `biome.json` in this repo).

```sh
cd ~/code/tinycld/drive
pnpm exec tinycld-pkg check        # biome + tsc + vitest + playwright --list, scoped to this member
pnpm exec tinycld-pkg test         # vitest only
pnpm exec tinycld-pkg test:e2e     # playwright (this package's specs only)
(cd server && go test ./...)       # Go tests for the server module
(cd cli && go test ./...)          # Go tests for the CLI module
```

Locally, `test:e2e` skips the `share-stub-*.spec.ts` specs and the stub-opener test in `open-in-app.spec.ts` when the `@tinycld/share-stub` package is not in the workspace. To run them, first scaffold it from the workspace root with `pnpm exec tsx drive/tests/scripts/scaffold-share-stub.ts`.

## CI

`.github/workflows/ci.yml` runs two jobs on every push to `main` and every PR. Both check this repo out into a member slot and assemble the workspace around it with `npx @tinycld/bootstrap@latest --assemble-only --with tinycld[@branch]` — preferring a `tinycld` branch with the same name as the PR's head branch so coordinated cross-repo work typechecks against the matching core, and falling back to its default branch — then `pnpm install` at the workspace root. Before that install, a **Scaffold share-stub** step runs `tests/scripts/scaffold-share-stub.ts --no-install`, which adds the `@tinycld/share-stub` package to the workspace. The `share-stub-*.spec.ts` specs and the stub-opener test in `open-in-app.spec.ts` need it, and on CI they fail without it (`requireShareStub()` in `tests/helpers.ts`). **Typecheck & Unit** runs `pnpm exec tinycld-pkg check` (biome + tsc + vitest + `playwright test --list`) from `drive/`, then `go build` + `go test -count=1 ./...` in `server/` and `go build && go test ./...` in `cli/`, since `tinycld-pkg` has no Go runner. **E2E** runs `pnpm exec tinycld-pkg test:e2e` under Playwright against a pre-built static web bundle and uploads the Playwright traces, screenshots, and videos as an artifact on failure.

## Package anatomy

- `manifest.ts` — single source of truth for capabilities (routes, public routes, nav, sidebar, slots, provider, help, settings, notifications, notificationTypes, search, migrations, collections, automation, seed, server module, payloads, cli, hooks, repository, peerVersions)
- `package.json` — name and exports map; framework deps come from the workspace root, and the `@tinycld/core` version pin lives in `manifest.ts` as `peerVersions`
- `tsconfig.json` — typecheck config (lint config lives in the app shell's `biome.json`)
- `vitest.config.ts` — vitest config, merged over `@tinycld/core/vitest-config`
- `pb-migrations/` — PocketBase migrations (symlinked into the app shell's server on `packages:generate`)
- `server/` — Go server module, registered by the generator
- `server/automation.go` — Go owner resolver and relation authorizer for the workflow-rules engine
- `cli/` — Go module contributing this package's `tinycld` command group
- `help/` — in-app help topics (markdown + frontmatter)
- `pb-hooks/` — server-side TS hooks (`*.pb.ts`): record hooks, the `$drive.*` bindings, and the `webdavHook({...})` interception points (see WebDAV above)
- `tests/` — vitest unit tests (`*.test.ts(x)`, run from this member with its own `vitest.config.ts`) and Playwright e2e specs (`*.spec.ts`, config in `playwright.config.ts`)
- `tinycld/drive/` — TypeScript source, including `automation.ts` (workflow-rules trigger and action definitions)

### Sidebar slot

Drive exposes one sidebar slot for other packages to extend:

- `sidebar.after-tree` — rendered below the folder tree, above the "Shared with me" / Recent / Starred section.

Other packages can target this slot via `sidebarContributions` in their manifest. See [Sidebar slots](https://tinycld.org/docs/anatomy/sidebar-slots) for the full contract.
