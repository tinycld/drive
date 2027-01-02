---
title: Trash
summary: Move files to the trash, restore them, and delete them for good
tags: [trash, delete, restore]
order: 90
---

## Moving things to trash

Right-click a file or folder, or use its **⋯** button, and choose **Move to trash**. The owner of the item and each person who can edit it can do this. The item goes to the trash of its owner. The message has **Undo** for the items that you can restore. When you cannot restore an item, because its owner is another person, Drive asks first and names the owner.

To move several items at once, [select them](help://drive:views-and-selection) and use the bar below the list, or press `Delete`. A large selection goes in parts: see "Many items".

When a person shared an item with you, **Remove from my files** in its **⋯** menu ends your own share. Drive asks first. The item stays for all other people. A share through a group, or of a folder above the item, has no such action.

When a folder goes to the trash, all other people lose it at once, with everything inside it. The owner of each item keeps it. Items in the trash:

- Show in the **Trash** section of the sidebar.
- Are not in search results.
- Still count toward your storage quota.

## Restoring

**Trash** has only your own items. Right-click one and choose **Restore**. An item of another person that you moved to the trash from a folder that you own comes back with **Undo**. After the message is gone, ask the owner of the item.

The item goes back to its place. When another item has its name now, the restored item gets a number, such as `report (1).pdf`. When the folder of the item is in the trash, the menu has **Restore to...**: pick another folder, or restore that folder first. With several items selected, **Restore to...** is there when one of their folders is gone, and all of them go to the folder that you pick.

The owner of an item in a restored folder has it at once. Other people get the files back within a short time. A restore gives back the access of before, and no more. A share that ended in the meantime does not come back, and a changed role stays changed. An item that was already in the trash before you trashed its folder stays in the trash.

## Many items

Drive moves more than 10 items to the trash in parts of at most 75 items. With more than one part, you see how far it is, and **Stop** stops before the next part. A part that is too large for the server goes again in smaller parts, down to one item. If a part fails, or one item is too large, the move stops, and a message tells how many items moved to the trash, which did not, and why. The items that did not move stay selected. This needs a connection.

A restore of more than 10 items also goes in parts, with **Stop**. If Drive gets no answer for a part, it asks one more time. If it still gets none, the message says for which items this is not known.

**Undo** in the message takes back all the items that moved. If some cannot come back, a message names them.

## Very large shared folders

Drive counts each share of each file. For example, 1,000 files that are shared with 2 people are shared 2,000 times in total. Drive can move a folder with up to 8,000 of these to the trash. Above this limit, Drive says so and does not move that folder. Move the folders in it to the trash one by one.

Do the same when the server takes too long for a folder in which things are shared with very many guests, about 1,000 or more. It does not help for guests who have a share of that folder itself.

For moves, see [Folders](help://drive:folders).

## Deleting for good

Right-click an item in **Trash** and choose **Delete permanently**. You cannot undo this.

A delete for good removes the item, its versions, its shares and links, and its stored files, and frees the storage. A folder takes everything inside it, also your files from it that are in the trash on their own. A file that another person owns is not deleted: it goes to the top of that person's **My Files**. If that person had put it in the trash before, it stays in their trash. When such a folder of another person is very large and shared, Drive refuses the delete and removes nothing. Restore your folder, move the folders out of that large one, and delete again.

A large delete takes some time. It stops when the person who started it loses the right to delete, or when the folder is restored. What is left stays in the trash and can be restored.

Drive does not empty the trash by itself.

## See also

- [Files](help://drive:files)
- [Folders](help://drive:folders)
- [Versions](help://drive:versions)
