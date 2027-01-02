---
title: Public share links
summary: Sharing files with people who don't have an account
tags: [share, public-link, link, expiry, folder, zip]
order: 80
---

## What a public link is

A public share link is a tokenized URL — anyone who has it can open the file without signing in. Use this when you need to share with someone who has no account, on a mailing list, or to embed a file in another tool.

The link looks like `https://{{server-host}}/p/drive/share/<token>`. The token is a long random string — guessing one is computationally infeasible.

## Who can create one

Only the **owner** of a file can create, modify, or revoke its public links. Editors and viewers of a file can use a public link someone else created, but they can't generate one themselves. If you don't see the public-link section in the share dialog, you're not an owner of that file — ask the owner.

## Creating a link

Open the share dialog (right-click → **Share**) and go to **General access**. Select **Restricted** to make the link. The row changes to **Anyone with the link**. Select **Copy public link** to copy the URL.

A new link is view-only. For a file, you can change its role to **Commentor** or **Editor**. A link to a folder can only view.

## Link settings

When a link exists, the share dialog shows its settings below the buttons:

- **Link expires** — select **In 7 days**, **In 30 days** or **In 90 days** to set the date after which the link stops working. Select **Never** to remove the date. A new link never expires until you set a date. After the date, the link shows a "Link expired" page.
- **Downloads** — the number of times the file was downloaded through the link.
- **Last opened** — the time of the most recent open of the link.

You cannot set a download limit for a link. The operator of the server can set a limit that applies to each link. When a link reaches that limit, it stops serving downloads.

You can also make a link with an exact expiry time from the [command line](help://drive:command-line).

## Disabling a link

Select **Revoke** in the share dialog. The link immediately stops working, and it never works again.

If you make a link again later, Drive makes a new link with a new URL. Links that people copied before still do not work, so send them the new one.

## What recipients see

Opening a public link takes the recipient to a minimal viewer page at `/p/drive/share/&lt;token&gt;`. They see:

- The file's name.
- The file itself — preview for previewable types (PDFs, images, video, audio, text), or a download button for everything else.
- An **Open in &lt;package&gt;** action if the file type has one (e.g. a workbook with an editor-role link opens the Calc editor).
- No nav rail, no sidebar, no other files from your Drive.

Recipients can't see who else has access or any of your other files.

## Commenting or editing with a code

On a link with the commenter or editor role, a person with no account can sign in with a code:

1. Enter your email address on the page of the link.
2. Enter the code from the email. The code is good for 15 minutes.

You then have a guest account, and the file is shared with you with the role of the link. A guest gets nothing else: not the folder that holds the file, and no other file.

If you have an account of the organization, sign in with it. A code does not sign you in.

When you revoke the link, or when it expires, the guest keeps the access. To end it, remove the person from the share.

An open link gives its role to each person who proves an email address. While the link is open, a guest whose share is weaker than the link gets the role of the link back with a new code. This also applies when you made the share weaker or removed the person.

To remove a guest for good, remove the person from the share, and also close the link or make it view-only.

To lower the access of a guest for good, change the share, and also lower the role of the link.

Only the owner of the file can close its link, also when the file is in a folder of another person.

For what a guest can do with the role, and who owns and pays for the files that a guest adds, see [What a guest can do](help://drive:sharing).

## Sharing a folder by link

You make a link to a folder the same way as a link to a file. A folder link is always view-only.

The recipient sees a list of the folder's files and subfolders. They can:

- Select a subfolder to open it. Select a name in the path above the list to go back up.
- Select a file to preview it.
- Select the download button on a row to download one file.
- Select **Download all** to download the open folder, with its subfolders, as one zip file.

The link always shows the folder as it is now. A file that you add to the folder later is visible through the link. A folder link also gives the files that other people put into the folder. A file or subfolder in your trash is not visible.

Each file downloaded through a folder link counts as one download. A zip also counts as one download, whatever number of files it holds.

One zip can have at most 2,000 files and folders, 500 MB, and folders 64 levels deep. For a larger folder, download its subfolders one by one.

One link gives at most 8 large downloads at one time, to all recipients together, and at most 4 to the recipients of one network: zips, and files above 1 MB. If you see "Too many downloads run at this time", wait until one of them ends, then try again.

## Best practices

- For sensitive files, prefer [direct shares](help://drive:sharing) over public links — direct shares require a sign-in, leave an audit trail, and can't be forwarded.
- Set an expiry for time-bound sharing (interview portfolios, draft documents).
- If you are not sure that a link is still in use, look at **Downloads** and **Last opened** in the share dialog.

## What your organization can see

An owner or an admin of your organization can see everything, also files that you did not share. This gives a manager, a member or a guest no more rights.

## For administrators: a link and the access of its owner

A public link is closed while its owner has no access to Drive (the level **None**). Visitors cannot open it. The link is not removed: it opens again when the owner has access again.

## See also

- [Sharing files with people](help://drive:sharing)
