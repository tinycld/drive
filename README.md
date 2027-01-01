# drive

Cloud file storage for a TinyCld app on web, iOS and Android, with WebDAV.

This is a feature package. It lives in `packages/drive/` of a TinyCld clone. It needs core and the `dav` package of the server.

## State

The package is in a conversion to Ferrobase. It has one page with the heading "My Files". It does not store, show or share files yet, and it has no WebDAV entry. The topics in `help/` describe the full feature set that the conversion must give.

## Files

| Path | Content |
|---|---|
| `manifest.ts` | Name, version, peers, navigation entry and client slots |
| `routes/` | The pages |
| `client/` | The entry of the key that opens the package (`t` then `d`) |
| `help/` | The help topics in the app |
| `seed-assets/` | Sample files for the seed |
| `tests/` | The e2e specs |

## Checks

Run these in the root of the TinyCld clone.

```sh
pnpm run check --package drive
pnpm run e2e packages/drive/tests/drive-browse.spec.ts
```

## License

See `LICENSE`.
