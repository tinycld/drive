# drive

Cloud file storage for a TinyCld app on web, iOS and Android, with WebDAV.

This is a feature package. It lives in `packages/drive/` of a TinyCld clone. It needs core and the `dav` package of the server.

## State

The package is in a conversion to Ferrobase. It has the schema, the rules, the access of each item and the seed. It has no screen for files yet: one page with the heading "My Files". The topics in `help/` describe the full feature set that the conversion must give.

## Who can do what

- No client deletes an item. `drive.deleteForever` does it.
- A person who does not own an item moves it only inside the folders of the same tree owner, never to the root. The tree owner is the owner of the top folder.
- A folder with items of other people does not leave its tree, also when its owner moves it.
- Only the owner of the top folder gets access to each item below it. So the end of a share ends the access to all that the person does not own.
- A person loses a hidden (trashed) item. Its owner does not.
- A member of a group reads the shares and the rows of `drive/access` of that group. A guest does not.
- An own item in a folder that the owner cannot read (after an offboard, or when a share of an editor ended) shows in My Files. The app gets the ids with `drive.strayItems` (at most 500) when My Files opens. So a right that ends while the page is open shows only after the next opening.
- A person with the level `none` in drive reads nothing of drive. Each read rule has `mayReadPackage('drive')`, and `roleOn` gives null. An owner and an admin read as before.

## Guests

For a guest with no row of a level the share is the grant. The slot `core.guestShares` and `server/guest-share.ts` say what a share permits; only a row of `drive/access` counts, so not a group and not an own item that nobody shared.

- A viewer changes nothing. A viewer has the own star and last view, and can leave the share.
- An editor writes items, versions and the trash below the share, and creates below a shared folder, never in the root. `server/access-rows.ts` gives a new item to the owner of the top folder, who pays its storage; `created_by` is the guest.
- Closed: share, link, invite, restore and delete for good.
- A file that a guest uploads and no item holds counts for nobody, until the server removes it.

## The tree and the trash

- The rows of `drive/access` that a write takes away go in that write. Jobs only add rows: `drive.spread-tree` gives the items below a new share or a moved folder their rows. `shares.spread_at` is null until it is done.
- `trashed_at` with no `trashed_root` says that a person put this item in the trash. The items below are in the trash from that write on. `drive.mark-tree` gives them `trashed_at` and `trashed_root` later, for the lists only.
- An item that a person put in the trash does not hold its name. A restore gives it a free one.
- A restore shows only the top item in its write. `drive.mark-tree` shows the rows of the items below, in parts. The owner of an item reads it at once.
- The owner of a document deletes an attached image with no trash.
- A client trashes and restores with a write of `trashed_at`. The owner of the top folder does not see a trashed item of another person, and restores it with `drive.restore`.
- `drive.deleteForever` starts the job `drive.delete-tree`.
- A move, a move to the trash and a new role of a share are refused above their bound of rows of `drive/access` (`shared/limits.ts`), until G199 of Ferrobase. A row is one file times one share: 1,000 files with 2 shares are 2,000 rows.
- Within that bound, such a write can end in `hook_timeout`. A screen then calls `drive.moveTree`, which does the rows in its own transaction, with parts for a large selection.
- Each walk down names the index with `INDEXED BY` (G215).
- `migrations/0001_init.sql` changed in place (`drive_shares.spread_at`).

## Versions

- A client calls `drive.replaceFile`, `drive.snapshot`, `drive.restoreVersion` and `drive.currentFile`. A viewer can call only `drive.currentFile`.
- A client gives `file`, `size` and `mime_type` only when it makes an item. `drive.replaceFile` changes them later. A write of a session of the kind `server` can change them, and it must keep the old content itself.
- An overwrite keeps the old content as a version first. The owner of the item pays for its versions. With no room, the write is refused.
- One call copies at most 1 GiB, and a restore copies the old content two times. Above the limit, the write is refused. G158 of Ferrobase will remove the limit.
- A job removes old automatic versions with no label each day. All of the last 7 days stay, then the newest of each day to 90 days, then the newest of each week.
- A peer calls `keepVersion` and `autoVersionsOn` of `@tinycld/drive/server/versions`. They check no access.

## WebDAV

`server/dav.ts` gives the entry `dav.files` with the alias `/drive`, and the function `dav.hooks`. `dav` writes as the user with a session of the kind `server`.

- The address of the files of a user is `/dav/files/<user id>/drive/`. A list of `/drive/` or `/dav/` does not show `files/`, and the app shows no user id yet.
- A PUT over a file keeps the old content as a version. With no room, or above 1 GiB, it answers 507.
- A file client gives no size. So before a new file, a PUT over a file and each file of a COPY, the hook asks for room for one byte: a full storage answers 507 with a text. The write refuses a file that is larger than the rest (403, no text). A folder, a MOVE and a rename ask nothing.
- A MOVE or a COPY onto an item puts that item in the trash. The shares, links, stars and versions stay with it.
- A DELETE writes `trashed_at`, and a walk of `dav` marks the items below.
- The home has no item that is shared only with a group, until G161 of Ferrobase. It has the attached images of the user in its root.
- `dav` does not make names NFC. A client that sends NFD names does not find its file by that name.

## Rules of automation

- `server/automation-definitions.ts` has the triggers `file-added`, `file-shared` and `share-link-created`, and the action `move-to-folder`. There is no mention trigger.
- `move-to-folder` is a native action (`server/move-action.ts`): the hooks get no user for a write of a rule. It makes the checks of a move by hand (`checkWrite`) with the owner of the rule, writes `parent` with full authority, and writes the audit entry. So it does not change `updated`.
- Drive has no trigger on a change of an item, because the write of the action has no mark of core.
- The mention trigger needs core: a personal rule sees only a record that its owner reads, and no client reads `core/comment_mentions`.
- `server/shape.ts` has the fields that the rules use. A test compares it with the schema.

## Storage, notices and the log

- The owner of an item pays for its file and its versions. A client gives `size` with a new item, so a job reads the real size (`server/sizes.ts`, until G60). An item with no file has the size 0.
- A size that the client gave too small passes the limit. The job still counts the real size, and the next upload is then refused.
- The versions follow the owner of their item.
- A new share with a person gives the notification `drive_file_shared`. A share with a group gives none.
- The audit log has items, shares and share links, never the token of a link.

## Invite

`drive.invite` (`item`, `emails`, `role`, `message`) is for the owner of the item. An address of an active user makes a share. Each other address makes a share link and sends it by mail, from a job. The answer is the same for both. At most 50 addresses in one call, and 300 addresses in 10 minutes for a user: the mail limit of a package (30 a minute) sends them all in that time. A mail over that limit waits, and no mail is lost. A demo user sends no mail.

## Share links

- Only the owner of an item makes and changes its links (`drive.makeLink`, `drive.changeLink`, `server/share/manage.ts`). `drive.invite` makes a link with the same function. The owner of a folder makes no link on an item of another person in it, and does not see or close the links of that item.
- A link of a folder is a viewer link. A closed link does not open again.
- A link of an item in the trash, or of a WebDAV copy that is not complete, answers as a link that does not exist.
- The public routes are below `/api/drive/share/`: `open`, `document`, `addresses`, `download`, `file`, and `visitor` for a signed-in person. `server/share/find.ts` says which files a link opens.
- To make or change a link, the owner needs the package level `full`. The owner can always close the link: also with less access, and as a guest.
- A link needs no account, so it has no package level. A signed-in person with the level `none` is a `visitor` of it and opens it as all do. A link whose owner has the level `none` is closed until the owner has access again (`server/share/find.ts`): that owner cannot list it. Nothing is written.
- A download counts when the visitor asks for it, and a view counts nothing (`server/share/count.ts`, the one place). `countShareDownload` of core applies the download limits: the settings `shareDownloadsPerLink` and `shareDownloadsPerLinkPerDay` of core, which the operator of the server can set.
- A link of a person who is disabled is closed. It opens again when the account is enabled again.
- A folder link: `children`, `thumb` and `zip` (`server/share/folder.ts`, `server/zip.ts`). A small picture has a ticket of the scope `drive-thumb`, so `/share/file` does not take it, and it counts nothing. A list has no owner, no person and no folder above the link. Its `path` has the folders from the one of the link to the listed one.
- The page of a link is `public-routes/share/[token].tsx`, with `components/public/`. A file uses `PublicShareLayout` of core, with the editor of a package when `core.previews` gives one for the type (`shareEditors`). A folder has its own list. The folder and the file of the preview are in the address. A member with an own right goes to the item in the app: `visitor` gives the item for that.

## A guest by code

`POST /api/drive/share/code` (`email`) and `POST /api/drive/share/verify` (`id`, `code`, `name`), both with the session of a commentor or editor link (`server/share/guest.ts`). A viewer link gets `no_sign_in`, and so does a link of a demo user.

- The code, the user and the session are those of Ferrobase: `codes.issue` with `proof: 'email'`, `codes.redeem`, `auth.users.ensure` with the role `guest`, and `auth.sessions.start`. A code is for one link, lives 15 minutes and ends after 5 wrong tries.
- The guest gets a share of the item with the role that the link has at the verify. A stronger share stays. A weaker one gets the role of the link at the next code, also when the owner made it weaker before.
- The close or the end of a link does not end that share, and a change of the role of the link changes no share.
- An owner, admin or member, and a guest with a second factor, get `full_sign_in`. A disabled user gets the answer of a wrong code.
- When the organization requires a second factor (`requireMfa`), no guest signs in by code. Server code cannot read that setting (G234 of Ferrobase), so the route sends the code, and the verify makes the account of the guest and then answers `full_sign_in`. There is no share and no session. The account stays, and a later code uses it again. A person with no account has no way to sign in.
- The session starts before the share. When the share then fails, the route answers 500 and Ferrobase ends the session.
- A fault of the server in `users.ensure` or `sessions.start` gets 503 `sign_in_failed`, and the server log has the step. A seat rule that fails is such a fault, because `users.ensure` gives `server_error` for it and not `seat_check_failed` (G235 of Ferrobase). The code is used then, so the visitor asks for a new one.
- Ferrobase limits the codes. One email address gets 5 code mails in 15 minutes. One network (`ctx.client.network`) has 30 code mails, new users and sessions in 15 minutes, all together: about 10 sign-ins. One network has 30 wrong codes in 15 minutes. A server can change these limits (`auth.throttle.*`). One user also starts at most 10 sessions in 15 minutes: this is a constant of Ferrobase, not a setting. A request over a limit gets 429.
- `users.ensure` can refuse a new guest: `no_seat` (a seat rule of a package refuses) and `address_in_use` (the server keeps the address for another sign-in). A name with a hidden character gets `invalid_name` before the code is used.
- A code mail counts against the mail limit of a package (`mail.packageSendsPerMinute`, 30 a minute). So all links together send at most 30 codes in a minute, and the invite mails use the same limit.
- An open link gives its role to each person who proves an address. To remove a guest for good, remove the share, and also close the link or make it view only. To lower the access of a guest for good, change the share, and also lower the role of the link. Only the owner of the file can close its link, also when the file is in a folder of another person.
- The server keeps no address of a deleted user. So the address of a removed person makes a new guest, with this share only.
- A guest with no row of a level writes what the role of the share permits (see "Guests" below). A guest with a row of the level `none` in drive gets the share and a session, and reads nothing of drive.
- A package that has the text of a document (text, calc) decides what its own collections give a guest.

## The zip

- `POST /api/drive/zip` (`item`, a user) and `POST /api/drive/share/zip` (`folder`, a visitor) give an address. It is good for 60 s and one time. `GET /api/drive/zip?token=` is a `stream` route: it makes the tree of that time again and sends the zip while it reads the files, with no compression.
- A user gets what that user can read. A zip of a link counts one download, at the POST.
- One zip has at most 2,000 files and folders, 500 MB and 64 levels (`shared/limits.ts`), until G159 of Ferrobase. The plan says 10,000. Each file that `files.get` opened stays in the memory of the call until its end (G231 of Ferrobase): measured 2027-01-01, 3,500 files of 1 kB pass and 4,000 end with "out of memory".
- The bytes do not stay in the memory: with 500 MB in five files, the server had 278 MiB before and 279 MiB at the most. On a Mac with a load above 60, that zip took 85 s.
- A file that is replaced or removed while the zip runs does not open any more. `_download_errors.txt` names it.

## Streams at one time

- A zip and a file above 1 MiB of a link are `stream` answers. All stream answers of all packages share the places of the server: `routes.streamCalls`, 16 with one shared thread (G232 of Ferrobase). A request that finds no place gets 503 after 5 s.
- So one link has at most 8 of them at one time, at most 4 of them for one network, and one signed-in user has at most 8 zips (`server/stream-lease.ts`). A request over a limit gets 429 `too_many_downloads`. A zip address that got 429 stays good. A file of 1 MiB or less does not count.
- A place is a lease in `kv`. The end, a cancel and an error of the stream free it. A lease of a stream that died ends after 10 minutes. A stream that runs longer than 10 minutes also loses its lease: this occurs only on a server with `--route-stream-limit-ms` above the default, and then more streams than the limit can run.
- No limit holds over many links. A person who runs a server with many large downloads can set more places: `ferrobase serve --set routes.streamCalls=<number>`, or the key `routes.streamCalls` in the config file. Each place can hold memory for as long as a slow visitor reads.

## A person who leaves

- With a new owner, the items of the root of the leaver go into one folder `Files of <name>` of that person. Then core gives the new owner each item, version and link.
- An item of the leaver in the folder of a third person stays there, and the new owner owns it. Its count is `itemsInFoldersOfOthers` in the audit entry of the delete. The screens must show it in "My Files" (task 15): that list has each own item whose parent the user cannot read. WebDAV shows such roots.
- The shares and rights of the leaver go. The links of the leaver close when there is no new owner.
- All of it is in the transaction of the delete, as one statement for each step. All hooks of a delete have 5 s together. Measured 2027-01-01 (Apple Silicon, load about 30): with 22,000 items and 30,000 rows of rights, the hooks of drive took 170 ms. With five times as many, 900 ms. With a limit of 1.25 s (a quarter), one shared folder of the leaver passed 10 of 10 with 10,000 and with 30,000 files. With 64,000 files it passed 2 of 3: a person with that many items can need a larger `serverCode.transactionHookLimitMs`.
- A write of several items has a cost for each item. With the limit of 25 ms (a quarter), a move of 10 files in one write passed and of 25 did not; a move to the trash of 50 passed and of 100 did not. A screen that moves or trashes a selection must send it in small writes.

## Words, pictures and export

- A write with a new file takes the words and the picture of the old one away, and starts the job `drive.read-file` (`server/texts.ts`), one file at one time. A write cannot convert.
- Words: docx, xlsx, pptx, rtf, epub, pdf and html are converted. Other text types give their bytes. `drive/item_texts` keeps the first 1 MiB.
- Picture (`items.preview`): a PNG of the first page of a docx, xlsx, pptx or pdf.
- `POST /api/drive/export` (`item`, `to`: `pdf` or `svg`) answers `{ file, url }`. The address is good for 10 minutes. The file belongs to no record, and a job deletes it after one day.
- A file above 5 MiB has no words, no picture and no export, until G160 of Ferrobase. A file that the converter cannot read has no words and no picture, and does not run again.
- The converter draws a whole sheet in one picture, so a large sheet has no picture.
- A run that ends in a throw or at a limit of time or memory runs one more time. Then the file has empty words and no picture.
- A user has 20 exports in 10 minutes. An export above 32 MiB is deleted and answers `too_large`.
- With a busy converter, the job starts again after 1 minute, and an export answers `server_busy`. Both need `convert.waitMs` well below the wall limit of a call (30 s): the default of `convert.waitMs` is 30 s, and then the call ends at its limit first.

## Kinds of documents

A package that knows a type of file gives its kind at the top of its server entry: `provideDocumentKind` of `@tinycld/drive/server/document-kinds`. Two kinds for one type stop the load.

- `text`: the words of a file, for the search. With it, drive makes no words and no picture by conversion.
- `blank`: the bytes of a new document, for the function `drive.newDocument` (`type`, `name`, `parent`). The user needs the right to write the folder. The server must read the bytes as one of the types of the kind.
- `render`: the fragment for `GET /api/drive/versions/render?version=`.
- `compare`: the fragment for `GET /api/drive/versions/compare?version=&with=`. `with` is a version or `current`. With no `with`, it is the version before.
- A version that the user cannot read, and a type with no kind, give 404. A fragment above 2 MiB gives 422.
- Drive does not clean the HTML. The kind cleans it, and a client shows it only in `HtmlSurface`.
- Drive calls a kind in its own function or route. There the imported `db` of the package of the kind does not work: a function of a kind uses `files` and `kv`.
- A compare of two contents of different types is `compare_unsupported`.
- **Open editors (G214).** Drive cannot ask a kind to write the open changes. So a version, a copy or a download can miss the last seconds of typing in a document that is open in an editor. `with=current` is the saved file.

## Use the rules in another package

1. Copy `schema/drive-rules.ts` and `schema/through-group.ts` to `schema/` of the package, with no change. Use `canReadItem` and `canWriteItem` in its rules, and `relation('drive/items')` for the field.
2. Name `drive` in `peerVersions` of its manifest.
3. In server code, get the role of a user on an item with `roleOn` of `@tinycld/drive/server/access`.

The two copied rules do not ask the level of drive. So a row of a peer stays readable for a person with the level `none` in drive, when the rules of the peer give it. The item itself, its file and `roleOn` are closed to that person. A peer adds `mayReadPackage` with its own name to its rules.

## Files

| Path | Content |
|---|---|
| `manifest.ts` | Name, version, peers, navigation entry and client slots |
| `schema.ts`, `schema/` | The collections and their rules. `schema/` has the files that a peer copies |
| `server/` | The hooks, the guards, the functions, the routes, the jobs, `roleOn`, the versions, the kinds of documents and the server tests |
| `shared/` | Code for both sides: the roles and the data of the seed |
| `migrations/` | The database migrations |
| `seed.ts` | The seed |
| `routes/` | The pages |
| `public-routes/` | The page of a link, which needs no sign-in |
| `client/` | The entry of the key that opens the package (`t` then `d`) |
| `help/` | The help topics in the app |
| `seed-assets/` | Sample files for the seed |
| `tests/` | The e2e specs, and in `tests/fixtures/` a fixture package that is a peer of drive |

## Checks

Run these in the root of the TinyCld clone.

```sh
pnpm run check --package drive
pnpm run e2e packages/drive/tests/drive-browse.spec.ts
```

## License

AGPL-3.0-only. See `LICENSE`.
