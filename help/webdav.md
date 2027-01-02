---
title: Mounting Drive as a network folder
summary: Connect to your Drive over WebDAV from macOS, Windows, or Linux
tags: [webdav, mount, network, finder, explorer]
order: 110
---

## What WebDAV does

With WebDAV, the file manager of your computer shows your Drive as a network folder: Finder on macOS, Explorer on Windows, Files on Linux. You can drag files in and out, and open them in the apps of your computer.

These are the same files that you see in the web app. A change on one side shows on the other side.

## The address

```
https://{{server-host}}/dav/files/<your user ID>/drive/
```

Copy your address in **Settings → Drive → File server**. A shorter address does not open your files. **Connect a device** in the sidebar of Drive opens this page.

A guest account does not have this setting. A guest finds the user ID with the [command line](help://drive:command-line).

The root of the folder has the items that you own and the items that a person shared with you by name. A folder that is shared only with a group is not there. An image that is attached to a document is also in the root, for each person who has the document and not only for its owner.

## Signing in

Use your email or username, and an [app password](help://core:security-app-passwords) for WebDAV. Your account password works only when you have no [two-step verification](help://core:security-mfa).

## Mounting on macOS

1. Open **Finder**.
2. Choose **Go → Connect to Server…** (or press **⌘K**).
3. Enter the address.
4. Click **Connect**.
5. Choose **Registered User** and enter your name and password.

## Mounting on Windows

1. Open **File Explorer**.
2. Right-click **This PC** and choose **Map network drive…**.
3. Pick a drive letter.
4. Enter the address.
5. Tick **Connect using different credentials** and click **Finish**.
6. Enter your name and password.

## Mounting on Linux (GNOME)

1. Open the **Files** app.
2. Click **Other Locations** in the sidebar.
3. In the **Connect to Server** box, enter the address with `davs://` in place of `https://`.
4. Click **Connect** and enter your name and password.

## What works over WebDAV

- Read and download files and folders.
- Upload files. When you replace a file, the old content stays in the version history.
- Create folders, rename, move and copy. A move follows the same rules as in the web app.
- Delete. The item goes to [Trash](help://drive:trash). Restore it in the web app.

## Documents that are open in an editor

A download or a copy can miss the last seconds of typing in a document that is open in an editor. Close a document before you replace it over WebDAV.

## Limits

- A move or a copy onto a file puts the old file in the trash. Some apps save in this way. The new file does not have the shares, links, stars and versions of the old one: restore the old file to get them.
- The largest upload is the limit of the server (100 MB if your administrator did not change it).
- When the storage is full, you cannot add a file, replace a file or copy a file. You can still move, rename and delete, and make folders.
- A folder whose files are shared more than 2,500 times in total cannot go to the [trash](help://drive:trash) over WebDAV.
- Sharing, public links, version history and search are only in the app.

## Troubleshooting

- **The connection fails**: make sure that the server opens in a web browser over HTTPS.
- **The sign-in fails**: make a new app password for WebDAV.
- **`.DS_Store` or `Thumbs.db` files appear**: your operating system writes them. They count toward your quota.

## See also

- [Uploading](help://drive:uploading)
- [Folders](help://drive:folders)
