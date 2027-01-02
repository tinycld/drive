---
title: Sharing files with people
summary: Giving other people access to specific files
tags: [share, permissions, collaboration]
order: 70
---

## Opening the share dialog

Right-click a file or folder and choose **Share**. Or select it and click the share icon in the toolbar.

## Adding people

Type a name or email in the **Add people** input. As you type, matching people show up — pick one. For each person you add, choose a role:

- **Viewer** — can open and download, but not edit, rename, move, or share further.
- **Editor** — can do everything Viewer can do, plus edit the file's contents (e.g. edit cells in a Calc workbook), rename, and move (see below).

Each file has one **Owner**, at first the person who made it. That role isn't assigned via this dialog. Owners can do everything an Editor can, plus share the file, delete it and change other people's roles.

Click **Send** to grant access. The other person now sees the file in their **Shared with me** section.

## Sharing with a group

Under the list of people in the share dialog is a **Groups** section. Choose
**Add group**, pick a role, and pick a group. Everyone in the group gets that
role on the file, including people who join the group later. In a folder with more than about 2,000 files and folders, you cannot change the role of a share. Remove the share and make a new one. Remove the group
or change its role from the same section. The same people can manage its
groups as its people.

A group can be an editor, commentor or viewer, never an owner. If someone is
shared with directly and also through a group, the stronger role applies.

Text documents and spreadsheets are files, so the same section appears in
their share dialogs. Admins create and manage groups under **Settings →
Groups**; see [Groups](help://core:groups).

## Changing or removing access

Each person who has access is listed below the input with their current role. Use the role dropdown next to their name to:

- Switch them between **Editor** and **Viewer**.
- **Remove access** — they immediately lose the file from Shared with me.

## Sharing folders

Sharing works the same way for folders. Granting someone access to a folder grants them the same access to every file inside it. Files added to the folder later inherit the access automatically.

If a file and one of its ancestor folders both have explicit shares, the *broader* of the two roles wins for any given user.

## The owner of the top folder

The owner of the top folder sees everything in it, also the files that other people add in its subfolders. That person can change or end each share inside it. Only the owner of a file or folder can share it with more people.

## Moving shared files

- If you own the file, you can move it to your own folders or to a shared folder that you can edit.
- If you don't own it, you can move it only between folders inside the same top folder, or between top folders of the same person, that you can edit. You can't move it to the top level.
- A folder that holds files of other people can't leave its top folder, also when the folder is yours. Move their files out first.

## What a guest can do

A guest is a person with a guest account. A guest gets only what people share with that account.

- With **Viewer** or **Commentor**, the guest opens and downloads. The guest cannot change a file.
- With **Editor**, the guest also edits, renames, moves within the shared folders and moves to the trash. In a shared folder, the guest can add files and folders, also with a [file client](help://drive:webdav).

A guest cannot add a file to the top level, share, make a public link, restore from the trash or delete for good. A share with a group gives a guest nothing.

A file or folder that a guest adds belongs to the owner of the top folder. It counts against the storage of that owner, and the guest cannot add it when that storage is full. When you end the share, the guest also loses access to what the guest added.

A person who was a member and is a guest now can still open and download their own files, but their public links do not open. They change or move such a file only when it is in a folder that is shared with them with **Editor**, and only inside shared folders.

When an admin gives a guest a level of access to Drive, that level applies, as for a member.

## Shared with me

The **Shared with me** section of the sidebar lists everything other people have given you access to. The files stay in the original owner's Drive — they're not copied. Edits you make (with Editor role) write back to the same file the owner sees.

## When you remove someone

Removing access is immediate. If no other share gives access, the person keeps only the files that they own. Their **Shared with me** view updates within seconds, and any tab they had the file open in stops being usable on the next interaction.

## When an admin takes Drive away

A person whose access to Drive is **None** sees no files, also not those that are shared with them. The shares stay, and work again when the access comes back. Owners and admins always have access.

## Sharing with people without an account

To share with people who don't have an account, use [public share links](help://drive:public-links) instead.

## See also

- [Public share links](help://drive:public-links)
- [Files](help://drive:files)
