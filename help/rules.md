---
title: Drive rules
summary: File and react to documents automatically
tags: [rules, automation, workflow, folders]
order: 100
---

Drive takes part in [automation rules](help://core:rules) with three triggers and
an action for filing things away.

## When a file is added

The trigger **A file is added** fires for anything new in your drive — an
upload, a new document or spreadsheet, or a folder. You can filter on name,
type, size, whether it's a folder, and which folder it landed in.

As a personal rule it fires for everyone who can see the folder the file
landed in, not only for the person who uploaded it. So a rule on a folder
shared with you runs when a teammate drops a file there — which is usually
what you want. A file added at the top level of My Files counts only for its
uploader.

Two filters do most of the work:

- **Folder** — react only to things arriving somewhere specific, which is what
  makes an auto-filing rule possible.
- **Type** — react only to PDFs, images, spreadsheets, and so on. This is also
  how you catch a new document or workbook being created, since those are drive
  items too.

## When something is shared

**A file is shared with me** fires when someone gives you access to a file or
folder. You can filter on which file, what level of access, and who shared it.

**A public link is created** fires when someone creates a share link. This one
is mostly useful as a shared rule that an admin manages: a link works for
anyone holding the URL, so a rule watching for them is how you notice
something being published outside your workspace. As a personal rule it means
"when *I* create a link", which is rarely what you want.

## Filing things away

The action **Move to folder** moves the file that started the rule into a
folder that you choose. It works only with **A file is added**. It moves with the
rights of the owner of the rule, and the same rules as a move by hand apply:

- The owner of the rule must be able to edit the file and the folder.
- Only the owner of a file takes it to the files of another person.
- Nothing moves into a folder in the trash, or into a folder inside itself.

A rule of the organization has the rights of the admin who owns it.

## To name a folder in a rule

Choose the folder by its name, in **Destination folder** or in a **Folder** condition. Type a part of the name to find it. The line below the name shows the folder that contains it.

For a **Folder** condition, you can choose each folder that you can see. For **Destination folder**, choose a folder that you can change. A folder that you can only view is gray, and you cannot choose it. The rule cannot be saved with such a folder. A folder in the trash, and each folder inside it, is not in the list. A folder inside a folder that was put in the trash a moment ago can still show for a short time; the rule cannot be saved with it.

## What the history of an organization rule shows

An organization rule with **A file is added** runs for each new file of each
person, also for private files. Its run history shows the name, type, size and
folder of each file to its author and to each owner and admin of the
organization. This includes files that they cannot open.

## Files that come over WebDAV

The size of a file that comes over [WebDAV](help://drive:webdav) is not known
when the rule runs. Do not use a size filter for these files.

## Recipes

**Auto-file invoices.** When a file is added, if the folder is Inbox and the
name contains `invoice`, move it to Invoices.

**Watch a folder.** When a file is added, if the folder is Invoices, send
yourself a notification.

**Keep an eye on large uploads.** When a file is added, if the size is greater
than some threshold, send yourself a notification.

## What rules can't do yet

- **Editing content.** Rules react to a file being *added*, not to its contents
  changing. Document and spreadsheet edits are collaborative operations rather
  than record changes, so they're invisible to rules.
- **Timing.** There's no way to say "if this hasn't been opened in 30 days" —
  rules react to events as they happen, not to time passing.
- **Acting on a different file.** Move to folder applies to the file that
  started the rule.
- **Mentions.** A rule can't start when someone mentions you in a comment.
