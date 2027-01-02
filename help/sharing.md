---
title: Sharing files with people
summary: Giving other people access to specific files
tags: [share, permissions, collaboration]
order: 70
---

## Opening the share dialog

Right-click a file or folder, or use its **⋯** button, and choose **Share**. Only the owner of the item, and the owner of the top folder above it, have this action. An item in the trash has none.

The owner of the item adds people and makes links. The owner of the top folder changes and removes the shares that are there. A guest account, and a person with read-only access to Drive, cannot add people.

## Adding people

Type a name or email in the field at the top. As you type, matching people show up: pick one. A whole email address of a person with no account works too, and Drive mails that person a link. You can add a message to that mail. A person who has access already is not offered; change their role in the list.

For each person you add, choose a role:

- **Viewer** — can open and download, but not edit, rename, move, or share.
- **Commentor** — as a Viewer, and can comment.
- **Editor** — as a Viewer, and can also change the contents, rename, move and put in the trash.

Each file has one **Owner**, at first the person who made it. An owner can do all that an Editor can, and also shares and deletes.

Click **Done** to give the access. The other person then sees the file in **Shared with me**.

## Sharing with a group

Under the list of people is a **Groups** section. Choose **Add group**, pick a role, and pick a group. Everyone in the group gets that role, also people who join the group later. Remove the group or change its role in the same section. The same people can manage its groups as its people.

In a folder with more than about 2,000 files and folders, you cannot change the role of a share. Remove the share and make a new one.

A group can be an editor, commentor or viewer, never an owner. If someone is shared with directly and also through a group, the stronger role applies. Admins manage groups under **Settings → Groups**; see [Groups](help://core:groups).

## Changing or removing access

Each person who has access is listed with their role. Choose another role in the menu beside the name, or use the trash button to remove the access. **Applying…** means that the share has not reached all files of a folder yet.

A person who has access through a folder above shows with **From** and the name of that folder, or **From a folder above** when you cannot open it. Change such access on that folder.

When a [public link](help://drive:public-links) of the file gives more than the share will, Drive asks first. You can close the link or lower its role there.

## Sharing folders

A share of a folder gives the same access to everything inside it, also to files that you add later. If a file and a folder above it are both shared with a person, the stronger role applies.

## The owner of the top folder

The owner of the top folder sees everything in it, also the files that other people add in its subfolders.

## Moving shared files

- If you own the file, you can move it to your own folders or to a shared folder that you can edit.
- If you do not own it, you can move it only between folders inside the same top folder, or between top folders of the same person, that you can edit. You cannot move it to the top level.
- A folder that holds files of other people cannot leave its top folder, also when the folder is yours. Move their files out first.

## What a guest can do

A guest is a person with a guest account. A guest gets only what people share with that account.

For a guest, Drive opens at **Shared with me**, and there is no **Trash**. A guest who has files from an earlier time as a member also has **My Files**, and Drive opens there.

- With **Viewer** or **Commentor**, the guest opens and downloads. The guest cannot change a file.
- With **Editor**, the guest also edits, renames, moves within the shared folders and moves to the trash. In a shared folder, the guest can add files and folders, also with a [file client](help://drive:webdav).

A guest cannot add a file to the top level, share, make a public link, restore from the trash or delete for good. A share with a group gives a guest nothing.

A file or folder that a guest adds belongs to the owner of the top folder. It counts against the storage of that owner, and the guest cannot add it when that storage is full. When you end the share, the guest also loses access to what the guest added.

A person who was a member and is a guest now can still open and download their own files, but their public links do not open. They change or move such a file only when it is in a folder that is shared with them with **Editor**, and only inside shared folders.

When an admin gives a guest a level of access to Drive, that level applies, as for a member.

## Shared with me

The **Shared with me** section of the sidebar lists what other people gave you access to. The files stay in the Drive of their owner: they are not copies.

To end your own share, use **Remove from my files** in the **⋯** menu of the item. Only its owner can share it with you again.

## When you remove someone

Removing access is immediate. If no other share gives access, the person keeps only the files that they own.

## When an admin takes Drive away

A person whose access to Drive is **None** sees no files, also not those that are shared with them. The shares stay, and work again when the access comes back. Owners and admins always have access.

## See also

- [Public share links](help://drive:public-links)
- [Files](help://drive:files)
