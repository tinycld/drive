---
title: Version history
summary: See earlier versions of a file, label them, and restore one
tags: [versions, history, restore, label, compare]
order: 60
---

## Open version history

In Drive, open the **Info** panel of a file, choose the **Versions** tab, and select **Open version history**.

The list of versions is grouped by day, newest first. On a wide window, the selected version shows beside the list. On a phone, the list fills the screen: tap a version to see it, and use **Back** to return to the list.

Each version shows its label or the time it was made, the people who made it, and a tag:

- **Auto**: Drive made the version automatically. It names the people who edited since the version before it.
- **Saved**: a person saved the version.
- **Upload**: a person uploaded a new version of the file.

## Upload a new version

In the menu of a file, choose **Upload new version** and pick a file. The file keeps its name, folder, shares and links. The content from before stays as a version. The owner and each person who can edit the file can do this.

Close the editors of the file before you upload. An open editor can write its content over the new version.

## Preview a version

The preview is read-only. Some file types have no preview. For these, the history shows **Download**.

## Compare versions

Select a version, then choose what the preview shows:

- **Version**: the selected version without marks.
- **vs. previous**: the selected version, with the changes since the version before it marked.
- **vs. current**: the saved file as it is now, with the changes since the selected version marked.

To compare two versions, select one, then ⌘-click the other one. On a phone, open one version, select **Compare with…**, then tap the other one in the list. **Clear** ends this compare.

Above the preview, **Changed by** names the people who edited in the compared range. Edits that are in no version yet are not counted.

Added text has a green background. Removed text has a red background and a line through it. Compare is not available for every file type.

## Label a version

1. Select the version.
2. Select **Rename version**.
3. Enter the name, and select **Save**. A name can have up to 500 characters.

To remove a label, leave the field empty. Only the owner and people who can edit the file can label.

## Restore a version

1. Select the version.
2. Select **Restore version**, then confirm.

The file gets the content of that version. The saved content from before stays as a version, and Drive names it "Before the restore of …". When the newest version has that content already, and it has a name or a person made it, it stays as it is. A new version named "Restored from …" is at the top of the list. Only the owner and people who can edit the file can restore.

Close the editors of the file before you restore. An open editor can write its content over the restored one.

## Download a version

Select the version, then select **Download version**. The current file does not change.

A file in the Trash shows its history, but you cannot restore or label a version there.

## Documents that are open in an editor

A version, a copy or a download of a document that is open in an editor can miss the last seconds of typing.

## Automatic versions

Automatic versions are off unless a person turns them on, because each one is a full copy of the file. An owner or admin turns them on for the organization in **Settings → Drive → Versions**. An editor can have a choice for one document.

## How long versions are kept

Saved versions, uploaded versions and versions with a label stay until the file is deleted permanently. Automatic versions with no label are thinned:

| Age of the version | What is kept |
|---|---|
| Up to 7 days | All automatic versions |
| 7 to 90 days | One for each day |
| More than 90 days | One for each week |

When Drive removes a version, the names of its editors go to the next newer version.

## Storage

A version counts against the storage of the file's owner, also when another person made it. While the owner is over the limit, Drive makes no automatic versions.

## When the file is deleted

A file in the [Trash](help://drive:trash) keeps its history. When you delete a file permanently, its versions are deleted too.

## See also

- [Files](help://drive:files)
- [Uploading](help://drive:uploading)
