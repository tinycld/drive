# drive

Cloud file storage for a TinyCld app on web, iOS and Android, with WebDAV.

This is a feature package. It lives in `packages/drive/` of a TinyCld clone. It needs core and the `dav` package of the server.

## State

The package is in a conversion to Ferrobase. It has the schema, the rules, the access of each item and the seed. It has no screen for files yet: one page with the heading "My Files". It has no WebDAV entry. A move does not change the access of the item yet, and a new share does not yet reach the items that are already in a folder. The topics in `help/` describe the full feature set that the conversion must give.

## Who can do what

- No client deletes an item. A server function will do it.
- A person who does not own an item moves it only inside the folders of the same tree owner, never to the root. The tree owner is the owner of the top folder.
- A folder with items of other people does not leave its tree, also when its owner moves it.
- Only the owner of the top folder gets access to each item below it. So the end of a share ends the access to all that the person does not own.
- A person loses a hidden (trashed) item. Its owner does not.

## Versions

- A client calls `drive.replaceFile`, `drive.snapshot`, `drive.restoreVersion` and `drive.currentFile`. A viewer can call only `drive.currentFile`.
- An overwrite keeps the old content as a version first. The owner of the item pays for its versions. With no room, the write is refused.
- One call copies at most 1 GiB, and a restore copies the old content two times. Above the limit, the write is refused. G158 of Ferrobase will remove the limit.
- A job removes old automatic versions with no label each day. All of the last 7 days stay, then the newest of each day to 90 days, then the newest of each week.
- A peer calls `keepVersion` and `autoVersionsOn` of `@tinycld/drive/server/versions`. They check no access.

## Use the rules in another package

1. Copy `schema/drive-rules.ts` and `schema/through-group.ts` to `schema/` of the package, with no change. Use `canReadItem` and `canWriteItem` in its rules, and `relation('drive/items')` for the field.
2. Name `drive` in `peerVersions` of its manifest.
3. In server code, get the role of a user on an item with `roleOn` of `@tinycld/drive/server/access`.

## Files

| Path | Content |
|---|---|
| `manifest.ts` | Name, version, peers, navigation entry and client slots |
| `schema.ts`, `schema/` | The collections and their rules. `schema/` has the files that a peer copies |
| `server/` | The hooks, the guards, the functions, the jobs, `roleOn`, the versions and the server tests |
| `shared/` | Code for both sides: the roles and the data of the seed |
| `migrations/` | The database migrations |
| `seed.ts` | The seed |
| `routes/` | The pages |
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

AGPL-3.0-only, as `package.json` says.
