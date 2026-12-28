---
title: Backups
description: Let Ducter put a locked backup of itself in your cloud drive, on a disk, on a NAS or in your own bucket every night, and start again from one on a new computer.
---

<!-- Not published yet: a page without `order` stays off the site, and it isn't in README.md. Both come with the release that has the screens. -->

# Backups

Everything your partner knows of you lives on one computer. With backups on, losing that computer costs you a new
computer and at most a day.

Every night Ducter puts what is new in the place you choose. It is locked before it leaves, so nobody can read it there. The
first one takes a while. After that a night is usually a few megabytes.

## Turn it on

Open Settings › **Your devices** › **Backup** (in the Mac app, Settings › **Where it runs** › **Backup**) and choose where backups should go:

- **A cloud drive whose app is on this computer**, by its name: iCloud Drive, Google Drive, Dropbox, OneDrive, Box, Nutstore
  or Synology Drive. Press it, and that is all. "Last night" then means that the backup is in the drive's folder on this
  computer. The drive's own app sends it up from there, so keep that app running and signed in.
- **A disk or a NAS** that is connected, by its name.
- **Another folder.** One on this computer's own disk works too, but if you lose the computer you lose both. Ducter says so.
- **Your own cloud storage**: a bucket at Cloudflare R2, or another that works like S3. See [Your own bucket](#your-own-bucket).

Ducter makes a folder there called **Ducter Backup** and touches nothing else. Leave it whole: a note inside says what it is, for the
day you tidy up.

Then it shows a **passphrase**, once. **Write it down, and not only on this computer.** You need it to open the backup on a new
computer. Without it nobody can open it, Ducter included. Then press **I've written it down**. If nobody has after a week, your partner reminds you once.

On a Mac, the system may ask whether Ducter may use that folder. The question is on the screen of the Mac that Ducter runs
on, so answer it there.

## What is in it

What a move to another computer takes: the conversation and every task's record, your partners, settings, projects, Autos, the keys you gave
Ducter, saved sign-ins and cards, your paired devices, chat apps, and what Ducter made for you.

**Your code repositories aren't in it**, and neither is work that is only in a task's own folder. Push what matters.
Your AI agents' sign-ins stay out too: you sign in to them again on the new computer.

A folder you moved to another disk and linked back, such as your media, goes along. Other links don't, and Ducter names them.

Ducter keeps a backup for each of the last 7 days, 4 weeks and 6 months, and clears the rest by itself. So a file, a saved sign-in or a card you
**delete** stays in older backups for up to 6 months, locked. Only what Ducter had [read in your AI agents' records](#when-you-have-something-forgotten) and you have it forget leaves them sooner.

Every night it also reads back a little of what is there, so that everything has been read again within a month. What went
bad is sent again from this computer. If it isn't here any more either, Ducter looks again for three days, as a drive may only be late, and then tells you what is missing.
The same goes for older backups that somebody deletes there.

## When a night doesn't work

A laptop that was asleep or a disk in a drawer is nothing to hear about. Ducter tries again, and goes on where it stopped. After seven days without a backup your
partner tells you once, and says why. The Backup row says the same until it works again.

A file Ducter can't read on this computer doesn't stop the rest. The Backup page and `ducter backup` say how many and which,
and if it goes on for a week your partner tells you too. It also tells you when most of your files are suddenly gone from this
computer: older backups still have them.

If files or older backups are lost for good, the Backup row says so, and its page says which ones.

## Lost the passphrase?

While Ducter still runs, choose **New passphrase**. It opens every backup there is, and nothing is sent again. Until you say that you've written it down, the old one still
opens them too. After that it no longer opens what is there. If both the computer and the passphrase are gone, the backup can't be opened.

A new passphrase doesn't shut out somebody who has the old one **and** an older copy of the file `key.json` or `key-copy.json`: their own copy, or
one from the drive's or bucket's version history. With both, and a way into the folder, they can open every backup in it, also later ones.
If that may have happened, start in a new place with a passphrase of its own: choose **Change place**, turn on **With a new passphrase**, then
choose the place. In a terminal:

```sh
ducter backup to <place> --new-passphrase
```

Backups go there once you have written the new passphrase down, and everything is sent again. The old folder still opens with the old passphrase, so delete it once
the new place has its first backup.

Whenever the passphrase or the place is changed, your partner says so once in the conversation. If it wasn't you, you know.

## Bring it back

On the new computer, open Ducter and choose **The old computer is gone, I have a backup**. Choose the place, type the passphrase, and take the
latest one or an earlier one. One that is missing something says how much. Every piece is checked before anything changes on that computer. If a newer one is there but can't be
read, or a file couldn't be brought back, Ducter says so. If a stretch of the conversation went bad there, everything else still comes back, and Ducter says from when to when
the missing part was. An earlier backup may still have it.

If the passphrase opens more than one folder there, Ducter lists them by the computer each came from, and you choose. You can also choose the folder itself, whatever its name is by now.

Then Ducter asks one question: is the other one gone for good? **Only one of the two may run.** If both do, both answer your
chats, every Auto runs twice, and the two drift apart.

What happened after that backup isn't in it. The new one goes on backing up to the same place.

## Your own bucket

Your provider gives you four things: the **address**, the **bucket**'s name, an **Access Key ID** and a **Secret Access Key**.

Most providers tell Ducter the **region** by themselves. If yours doesn't, Ducter asks for it, and your provider's page shows it.

For Cloudflare R2: make a bucket, then an API token with **Object Read & Write** for that one bucket. The address looks like
`https://<account id>.r2.cloudflarestorage.com`.

Give the key only this one bucket. Ducter keeps it on its own computer, never shows it again, and never gives it to a task or
an AI model.

If you want backups to survive somebody taking over the computer Ducter runs on, lock objects in the bucket for 90 days in your provider's
own settings. Leave out `key.json` and `key-copy.json`, so a new passphrase still works. Ducter then clears old backups later, when the lock allows it.
What you have Ducter forget of your AI agents' records stays in the locked ones until then too.

## Google Drive or OneDrive on a server

Ducter doesn't sign in to these itself. Their terms for other companies' programs rule out backups. Two ways work:

- Run Ducter, or its backup folder, where the drive's own app runs.
- Back up to a NAS, and let the NAS's own sync send that folder on. Synology's Cloud Sync and others like it do that. Set it to upload only.

## When you have something forgotten

If you turn off **Read what they keep**, or choose **Leave this folder out**, Ducter forgets what it had told you from your AI agents' records. That leaves the backups
too, the next night. Until then the older ones still hold it, locked. If something there
is damaged it can take a few nights more; if it takes longer, Ducter tells you. A place you no longer back up to keeps what it had.
Cloud drives also keep deleted files for a while, often 30 days and sometimes longer. Empty the drive's own trash if that matters.

Nothing else you have it forget leaves them. A memory you forget is still in the conversation it came from, here and in the backups.

## From a terminal

For a server, or because you are there anyway:

```sh
ducter backup                                # how it stands, and the places this computer has
ducter backup to "Google Drive"              # or a disk's name, or a folder: ducter backup to /mnt/nas
ducter backup to https://<address> <bucket>  # asks for the key; a region, if it wants one, goes last
ducter backup now
ducter backup passphrase                     # a new one
ducter backup to /mnt/new --new-passphrase   # a new place that the old passphrase doesn't open
ducter backup stop                           # what is there stays
```

If a new passphrase was never written down, `ducter backup` says so and ends with 1.

In a script, the key comes as two lines on standard input, never as an argument.

Start from a backup on a new computer:

```sh
ducter backup restore /mnt/nas               # the latest one; an earlier one: --at 2026-12-01
ducter move --other-is-gone                  # once you are sure the other one is
```

`--at` is the day on this computer's clock. With several folders there, name the one you mean: `ducter backup restore "/mnt/nas/Ducter Backup 2"`.

**In a container**, mount the folder beside Ducter's own and name it:

```yaml
    volumes:
      - ./ducter:/data
      - /mnt/nas/ducter:/backup
```

```sh
docker compose exec ducter ducter backup to /backup
```

The folder has to be writable for the user that owns `/data`.

One file you carry by hand is something else, and still there: [Keep a backup file](move.md#keep-a-backup-file).
