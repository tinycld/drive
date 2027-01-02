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

Only the **owner** of a file or folder can make, change or revoke its public links, and only the owner sees them. A guest, and a person with read-only access to Drive, cannot make a link. If the share dialog has no **General access**, ask the owner.

## Creating a link

Open the share dialog (right-click → **Share**) and go to **General access**. Select **Restricted** to make the link. The row changes to **Anyone with the link**. Select **Copy public link** to copy the URL.

A new link is view-only. For a file, you can change its role to **Commentor** or **Editor**. A link to a folder can only view.

## Link settings

When a link exists, the share dialog shows its settings below the buttons:

- **Link expires** — select **In 7 days**, **In 30 days** or **In 90 days** to set the date after which the link stops working. Select **Never** to remove the date. A new link never expires until you set a date. After the date, the link shows **Link not available**.
- **Downloads** — the number of times the file was downloaded through the link.
- **Last opened** — the time of the most recent open of the link.

You cannot set a download limit for a link. The operator of the server can set a limit that applies to each link. When a link reaches that limit, it stops serving downloads.

You can also make a link with an exact expiry time from the [command line](help://drive:command-line).

## Disabling a link

Select **Revoke** in the share dialog. The link immediately stops working, and it never works again.

If you make a link again later, Drive makes a new link with a new URL. Links that people copied before still do not work, so send them the new one.

## What recipients see

A public link opens a page that needs no account. It shows:

- The name of the file, and the name of your organization.
- The file itself: a preview for types such as PDF, image, video, audio and text. An app of your server can show its own view for its file type.
- A **Download** button.
- For a file with no content yet: its name and **This file has no content yet.**, with no **Download** button. A folder link shows such a file in its list.
- No sidebar and no other file from your Drive.

Recipients cannot see who else has access, or any of your other files.

A person of your organization who already has access to the file goes to the file in Drive.

If the link does not open, the page says why:

- **Link not available**: the link expired or was revoked, or it is closed for another reason. Ask the person who sent it.
- **Link not found**: there is no such link, or the file was removed or is in the trash.
- **Could not open this link**: the server did not answer, or it got too many requests. The link can still be good. Select **Try again**.

## Commenting or editing with a code

On a link with the commenter or editor role, a person with no account can sign in with a code:

1. Select **Sign in with your email** on the page of the link.
2. Enter your email address, then select **Send code**.
3. Enter the code from the email. At your first sign-in, also enter your name, which other people see. Select **Sign in**. The code is good for 15 minutes. With no email, select **Send a new code**.

You then have a guest account, and the file is shared with you with the role of the link. A guest gets nothing else: not the folder that holds the file, and no other file. A guest who signed in with a code cannot set or change a password, and cannot register a phone for push notifications.

For some file types, the page of the link only shows the file. After you sign in, select **Open in Drive** to work with it. To end your session on the device, select **Sign out**.

If you have an account of the organization, sign in with it. A code does not sign you in. Then open the link again.

When a person is signed in on the device already, the page asks you to select **Sign out** first. Your code stays good: select **Sign in** again.

When you revoke the link, or when it expires, the guest keeps the access. To end it, remove the person from the share.

An open link gives its role to each person who proves an email address. While the link is open, a guest whose share is weaker than the link gets the role of the link back with a new code. This also applies when you made the share weaker or removed the person.

To remove a guest for good, remove the person from the share, and also close the link or make it view-only.

To lower the access of a guest for good, change the share, and also lower the role of the link.

Only the owner of the file can close its link, also when the file is in a folder of another person.

For what a guest can do with the role, and who owns and pays for the files that a guest adds, see [What a guest can do](help://drive:sharing).

## Sharing a folder by link

You make a link to a folder the same way as a link to a file. A folder link is always view-only.

The recipient sees a list of the folder's subfolders and files, with the folders first. They can:

- Select a subfolder to open it. Select a name in the path above the list to go back up. The back button of the browser, or of the phone, also goes back one folder.
- Select a file to preview it.
- Select the download button on a row to download one file.
- Select **Download all** to download the open folder, with its subfolders, as one zip file.
- Select **Show more** when a folder has more items than one page.

The link gives the folder as it is. The list does not change by itself: reload the page to see a file that you added later. A folder link also gives the files that other people put into the folder. A file or subfolder in your trash is not visible.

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
