---
title: Folders
summary: Creating and navigating the folder hierarchy
tags: [folders, navigation, organize]
order: 30
---

## Creating a folder

Click the **New folder** button above the list, or **New** in the sidebar and then **New folder**, or press `⇧F`. Drive then asks for a name. The folder is created at your current location: inside the folder that you view, or at the top if you are in My Files.

## Navigating folders

- **Sidebar tree** — your folders under **My Files** expand and collapse. Click a folder name to go to it; click the arrow to expand without going there.
- **Folder view** — on a wide screen, double-click a folder in the list or grid to open it. On a phone, tap it.
- **Breadcrumbs** — on a wide window, the path above the list (such as `My Files / Projects`) takes you back to a folder above. On a phone, use **Go up**.
- **Back button** — your browser's back button reverses the last navigation.

## Renaming a folder

Right-click the folder, or use its **⋯** button, and choose **Rename**. To rename the open folder, use the pencil button beside its name. Share links and the files inside keep working.

## Moving folders and files

Right-click the item, or use its **⋯** button, and choose **Move**. Then pick a folder: **My Files**, one of your folders, or a folder that is shared with you and that you can edit. See [Moving shared files](help://drive:sharing) for the items of other people.

You can also [drag items into a folder](help://drive:views-and-selection), or move several selected items at once.

A move keeps the versions, the links and the own shares of the item. The access that came from the old folder ends, and the shares of the new folder apply.

## Very large shared folders

Drive counts each share of each file. For example, 1,000 files that are shared with 2 people are shared 2,000 times in total. Drive cannot do a move in one step when the move ends shares more than 2,000 times in total. An example is a move out of a shared folder. The limit is for all folders that you move together. Above this limit, Drive can still do the move in one step for up to 8,000 times, with at most 75 files or 25 folders together.

Drive then says so and changes nothing. Move fewer folders at a time, or the folders in them one by one. A move that stays in the same shared folder has no such limit.

## Copying

To copy a file, open its **⋯** menu and choose **Make a copy** or **Copy to folder**. The copy is yours, has no shares, and changes to it do not change the original. A copy of a document that is open in an editor can miss the last seconds of typing. A folder has no copy, and a file larger than 1 GB cannot be copied. From a terminal, `tinycld drive cp` copies any file (see [Command line](help://drive:command-line)).

## Downloading a folder

A folder downloads as one zip file, with its subfolders. The zip has only what you can read.

One zip can have at most 2,000 files and folders, 500 MB, and folders 64 levels deep. For a larger folder, download its subfolders one by one. You can run at most 8 zip downloads at one time.

## Empty folders

Empty folders take no storage, and Drive does not remove them by itself.

## See also

- [Files](help://drive:files)
- [Trash](help://drive:trash)
