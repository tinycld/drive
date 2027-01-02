---
title: Drive from the command line
summary: List, upload, download and organize your files from a terminal.
tags: [cli, terminal, automation, upload, download]
order: 130
---

The command `ferrobase remote` works with your files from a terminal. It needs the `ferrobase` program. You see and change only what you can in the app.

## Sign in

```
read -rs PASSWORD
echo "$PASSWORD" | ferrobase remote login --url https://{{server-host}} --email you@example.com --password-stdin
ferrobase remote status --json
```

The first line waits for your account password and does not show it. With two-step verification, add `--mfa-code-stdin` and give the code on the second line of the input. The status shows your user ID. To sign out, use `ferrobase remote logout`.

## IDs

Each command names an item by its ID. `null` as a parent is the top of My Files.

```
ferrobase remote record list drive/items --where '{"_and":[{"parent":{"_is_null":true}},{"trashed_at":{"_is_null":true}}]}' --fields name,is_folder,size --order name
ferrobase remote record list drive/items --where '{"parent":{"_eq":"<folder-id>"}}' --fields name
ferrobase remote record list drive/items --where '{"name":{"_eq":"report.pdf"}}' --all
ferrobase remote record get drive/items <item-id>
```

A list shows one page. Add `--all` for all pages. Add `--json` to a command for output that a script reads.

## Download

```
ferrobase remote call drive.currentFile --data '{"item":"<item-id>"}'
ferrobase remote file download <file-id> --output report.pdf
```

## Upload

An upload has two steps: send the file, then make its item with the ID of the file.

```
ferrobase remote file upload report.pdf --json
ferrobase remote record create drive/items --data '{"name":"report.pdf","is_folder":false,"owner":"<user-id>","parent":"<folder-id>","file":"<file-id>"}'
```

To replace the content of a file, upload the new file, then:

```
ferrobase remote call drive.replaceFile --data '{"item":"<item-id>","file":"<file-id>"}'
```

## Organize

```
ferrobase remote record create drive/items --data '{"name":"Reports","is_folder":true,"owner":"<user-id>"}'
ferrobase remote record update drive/items <item-id> --data '{"name":"final.pdf"}'
ferrobase remote call drive.moveTree --data '{"items":["<item-id>"],"write":"move","parent":"<folder-id>"}'
ferrobase remote call drive.copyItem --data '{"item":"<item-id>","name":"copy.pdf","parent":null}'
```

## Trash

```
ferrobase remote call drive.moveTree --data '{"items":["<item-id>"],"write":"trash"}'
ferrobase remote record list drive/items --where '{"trashed_at":{"_is_null":false}}' --fields name
ferrobase remote call drive.restore --data '{"item":"<item-id>"}'
ferrobase remote call drive.deleteForever --data '{"item":"<item-id>"}'
```

`drive.deleteForever` deletes an item in the trash for good. It asks nothing. See [Trash](help://drive:trash).

## Versions

```
ferrobase remote call drive.snapshot --data '{"item":"<item-id>","label":"before rewrite"}'
ferrobase remote record list drive/versions --where '{"item":{"_eq":"<item-id>"}}' --fields number,label,source,size --order=-number
ferrobase remote call drive.restoreVersion --data '{"item":"<item-id>","version":"<version-id>"}'
```

## Sharing

```
ferrobase remote record list users --where '{"email":{"_eq":"ada@example.com"}}' --fields email
ferrobase remote record create drive/shares --data '{"item":"<item-id>","user":"<user-id>","role":"viewer"}'
ferrobase remote record list drive/shares --where '{"item":{"_eq":"<item-id>"}}' --fields user,group_id,role
ferrobase remote record delete drive/shares <share-id> --yes
```

The role is `viewer`, `commentor` or `editor`. See [Sharing](help://drive:sharing).

## Public links

```
ferrobase remote call drive.makeLink --data '{"item":"<item-id>","role":"viewer"}'
ferrobase remote record list drive/share_links --where '{"item":{"_eq":"<item-id>"}}' --fields token,role,is_active,expires_at,downloads
ferrobase remote call drive.changeLink --data '{"link":"<link-id>","expiresAt":1830297599000}'
ferrobase remote call drive.changeLink --data '{"link":"<link-id>","isActive":false}'
```

`expiresAt` is a time in milliseconds since 1970. The address of the link is `https://{{server-host}}/p/drive/share/<token>`. See [Public links](help://drive:public-links).
