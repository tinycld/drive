---
title: Folders
summary: Creating and navigating the folder hierarchy
tags: [folders, navigation, organize]
order: 30
---

## Creating a folder

Two ways:

- Click **New** in the sidebar and choose **New folder**.
- Click the **New folder** button in the toolbar of the current view. On a narrow window the toolbar folds its actions into a **More** menu — look for **New folder** there.

Either prompts for a name. The folder is created at your current location — inside whatever folder you're viewing, or at the root if you're in My Files.

## Navigating folders

- **Sidebar tree** — the folder hierarchy under **My Files** expands and collapses. Click a folder name to jump to it; click the chevron to expand without jumping. The tree auto-expands to show your current location.
- **Folder view** — double-click any folder in the main view to enter it.
- **Breadcrumbs** — the path at the top of the workspace (e.g. `My Files / Projects / 2026`) lets you jump back to any ancestor. The first item, **My Files**, is a link to the Drive root.
- **Back button** — your browser's back button (or the swipe-back gesture on iPad) reverses the last navigation.

## Renaming a folder

Right-click the folder and choose **Rename**, or select it and use the toolbar's **Rename** button (under **More** on a narrow window). References to the folder from other places (share links, Calc workbooks stored inside it) keep working — the folder's identity doesn't change with its name.

## Moving folders and files

Two ways to move things:

- **Drag** the file or folder onto a destination. Drop targets are: any folder in the main list or grid, any folder in the sidebar tree, **My Files** in the sidebar (moves to the root), and any ancestor in the breadcrumb path. The target highlights while you hover a valid drop. If the folder you want is out of view, hold the item near the top or bottom edge of the list: the list scrolls until you move away from the edge. To move several items at once, select them first (click to select, ⇧-click or ⌘-click to extend), then drag any one of the selection — the whole group moves together.
- **Right-click → Move** opens a folder picker. Choose any destination and confirm.

Drive won't let you drop a folder into itself or into one of its own subfolders, and dropping onto the folder an item already lives in does nothing.

Moving preserves all permissions, versions, and share links.

## Very large shared folders

Drive counts each share of each file. For example, 1,000 files that are shared with 2 people are shared 2,000 times in total. Drive cannot do a move in one step when the move ends shares more than 2,000 times in total. An example is a move out of a shared folder. The limit is for all folders that you move together. Above this limit, Drive can still do the move in one step for up to 8,000 times, with at most 75 files or 25 folders together.

Drive then says so and changes nothing. Move fewer folders at a time, or the folders in them one by one. A move that stays in the same shared folder has no such limit.

## Copying

Drive's file list has no copy action. To copy a document or spreadsheet, open it in Text or Calc and choose **File → Make a copy**. The copy is independent — changes to it don't affect the original. From a terminal, `tinycld drive cp` copies any file (see [Command line](help://drive:command-line)).

## Downloading a folder

A folder downloads as one zip file, with its subfolders. The zip has only what you can read.

One zip can have at most 2,000 files and folders, 500 MB, and folders 64 levels deep. For a larger folder, download its subfolders one by one. You can run at most 8 zip downloads at one time.

## Empty folders

Empty folders are fine — they don't take any storage. Drive doesn't auto-clean empty folders.

## See also

- [Files](help://drive:files)
- [Trash](help://drive:trash)
