---
title: Move Ducter to another computer
description: Move your Ducter to a new Mac or a Linux server with everything in it, keep an encrypted backup file you can start from, and move back.
order: 3.2
---

# Move Ducter to another computer

Your Ducter runs on one computer: maybe the Mac you started on. One day you may want it on a
Linux server that never sleeps, or on a new Mac. Moving it should lose nothing: not the conversation,
not your partners, not the phone you paired, not the Autos it runs for you.

There are two ways, and both end with everything in its new place:

- **Both computers are here.** [Move it over the network](#move-it): two commands, and Ducter runs on
  the new one.
- **You have a backup file, and the old computer is gone.** [Start from a file](#start-from-a-file).

One rule holds throughout: **only one of the two ever runs.** The old one lets go first, and only then can
the new one start. If anything breaks off in between, nothing is lost, and `ducter move` on
either computer says where it stands and what you can do.

## See the plan

On the computer Ducter runs on, open a terminal and run:

```sh
ducter move --plan
```

To name where it would go, add `--to` and the computer's name:

```sh
ducter move --plan --to hel
```

If that computer already does tasks for your Ducter (see [Add a computer](add-a-computer.md)),
the plan knows what kind of computer it is. Any other name is taken to be a Linux server, and the plan says so.

The plan comes in your language (`DUCTER_LOCALE=zh` or `en` picks one) and has these parts:

- **What stops the move for now:** shown first, only when there is something: the tasks you have in
  your own terminal. Close them there and press **Take it back** in Ducter. Until then Ducter won't
  make a bundle or send anything, so that no conversation is open in two places.
- **Goes with it:** the conversation and every task's record (with how many entries), your
  partners, settings, Autos, the keys you gave Ducter (named, never shown), your saved
  sign-ins and cards, your paired devices, chat apps, notifications, who your partner is in
  Nowledge Mem, and what Ducter made for you, each with its size.
- **To do again on the new computer:** signing in to each AI agent, to GitHub and to Nowledge
  Mem. Those sign-ins belong to each program on this computer, and Ducter never copies them.
  Moving to a different kind of computer (a Mac to a Linux server) also means signing in again
  to the sites in Ducter's own browser.
- **What follows the new address:** your Ducter apps, the command line and the computers that
  do tasks are told the new address by the old computer, with no pairing again. A web page stays on its
  address; the old one shows a link to the new one. Telegram, Slack, Feishu / Lark and WeChat need
  nothing changed in the apps. If you use your own domain, its DNS record has to point at the new computer.
- **Work under way:** what happens to each task that's open. Each one goes on where its files are: a task on
  the old computer goes on there, in the same folder and the same conversation with its agent, and a task on
  another computer keeps going there. There is nothing to push or finish first.
- **Stays on this computer:** the code in your repositories, the folders your tasks work in, and what only a
  Mac can do (your Chrome, your Mac apps, and on Apple silicon Ducter's own phone). The old computer goes on
  doing tasks for your Ducter, so all of it keeps working while that computer is on.
- **Worth knowing:** tasks under way, devices that haven't connected for a month, how much free
  space the new computer needs.

Add `--json` for the same plan as data.

## Move it

Install Ducter on the **new** computer. There, run:

```sh
ducter move --receive --listen
```

It prints one command with an address and a one-time code, and waits. The code is replaced every
10 minutes, and the new one is printed. Ducter may already be running there, as long as nobody has said
anything to it yet.

If you already know the address your phone will use to reach the new computer, add it, and your devices
follow by themselves: `ducter move --receive --listen --at https://ducter.example.com`.

On the **old** computer, run the command it printed:

```sh
ducter move --to http://192.168.1.20:7777 --code ABCD-EFGH-JKMN
```

Then this happens:

1. The two check the code. If it's wrong, or they can't reach each other, nothing changes.
2. The old Ducter takes no new work and lets tasks reach the end of what they are doing. If some are
   still at it after ten minutes, it asks you.
3. It stops, and sends everything over one encrypted connection. The new computer checks every file and
   every entry of the Log.
4. The old one lets go. The new one starts: your chats, Autos and tasks go on there.

Over plain `http`, both computers have to be on your own network (or your Tailscale). Anywhere else, give
the new one an `https` address.

At the end the old computer lists what to sign in to again on the new one. On a Linux server, let the server keep Ducter running:
`ducter service install`.

**Leave `ducter up` running on the old computer for a few days.** It is no longer your Ducter, but it
tells your phone, apps and other computers where it went, the next time each one looks. It also goes on
doing tasks for your Ducter, as one of [your computers](add-a-computer.md), with nothing to connect. Tasks whose
files are there wait for it while it is off, and you can move one to another computer. New tasks start on the new
one. If you
gave the new computer its address only later (your own domain, or Tailscale), tell the old one:

```sh
ducter move --at https://ducter.example.com
```

## What to sign in to again

- **Each AI agent** (Claude Code, Codex and the others), **GitHub** and **Nowledge Mem**. Their
  sign-ins belong to those programs, and Ducter never copies them.
- **The sites in Ducter's own browser**, when the new computer is a different kind of system.
- **Your partner's Nowledge Bridge connection** isn't handed over by itself yet. Look at it in Settings on
  the new computer.

## If something goes wrong

Run `ducter move` on either computer. It says where that one stands and every way on:

| What you see | What it means | What you can do |
|---|---|---|
| The old one is stopped and hasn't let go | The sending broke off. Nothing is lost, and the new computer can't start | Send it again, or `ducter move --unfreeze` to go on where you were |
| The old one has let go, and the new one hasn't said it started | The last word didn't get through | It is told again by itself while `ducter up` runs on both. If they can't reach each other, type the code the old one shows on the new one: `ducter move --code …` |
| The new computer broke or is gone | | On the old one, `ducter move --other-is-gone`. It says what is lost (everything since the move) and asks first |

## Move back

It is the same move the other way round. On the old computer:

```sh
ducter move --receive --listen
```

Then run what it prints on the computer Ducter is on now. Everything is sent again, with all that
happened since, and the old computer stops doing tasks for the other one first. The old computer keeps
its data as it was when it let go until you do this; nothing deletes it by itself.

What only that computer has stays there: the folders your tasks worked in, before the move and since, and
anything Ducter doesn't know. Those tasks go on in them. If the same file of a task's work changed on both sides,
the one that arrives counts, and the other is kept beside the data folder, in a folder ending in `.before-` and a number.

## Keep a backup file

Write everything into one file, whenever you like:

```sh
ducter move --bundle ~/Desktop/ducter.ducter
```

Ducter prints a passphrase once. **Write it down.** The passphrase is not inside the bundle and
is not saved anywhere on the computer, so Ducter cannot show it again. If you would rather choose
the passphrase yourself, add `--passphrase-stdin` and pipe it in; it is read once and not saved.
Without the passphrase the file opens nothing.

Your Ducter keeps running and answering meanwhile. What happens after the file is made isn't in it.

**What it carries:** the conversation and every task's record, your partners and their
looks, settings and projects, Autos, the keys you gave Ducter, account connections,
your saved sign-ins and cards (locked again, so the old computer's key stays there), your paired
devices with Ducter's own key, chat apps and where they had read up to, notifications, who your
partner is in Nowledge Mem, what Ducter made for you, and the Cloudflare tunnel if you
use one.

**What it leaves out, and says so:** the AI agents' sign-ins, GitHub's and Nowledge Mem's
sign-ins, the code in your repositories, the tasks' working copies and folders, the keys Ducter keeps on this
computer for its tasks, the sign-ins in Ducter's own browser (unless `--to` names a computer that already does
tasks for you and is the same kind of system), and programs, updates and logs that are made
again there.

## Start from a file

On a computer whose Ducter is new (nobody has said anything to it), copy the file there and run:

```sh
ducter move --receive ~/Desktop/ducter.ducter
```

Type the passphrase when it asks. It checks every file and every entry of the Log before it keeps
anything; if anything is wrong, it writes nothing.

It doesn't start yet, because a file can't know whether the Ducter it came from still runs. That is
yours to say:

```sh
ducter move --other-is-gone
```

**Say yes only if the other one is gone, or will never run again.** Ducter looks for it at every address it
knows and refuses if it answers, but it can't see a computer that is switched off. If both run, both
answer your chats, every Auto runs twice, and the two drift apart for good.

In a script, both steps are one line:

```sh
ducter move --receive ducter.ducter --passphrase-stdin --other-is-gone --yes < passphrase.txt
```

The code and folders your tasks worked in aren't in the file. On another computer, a task that works in a folder or a
repository says that the old computer can't be reached; you can have it go on on another one. A task without
a folder goes on from its record.

Your phone and apps look for Ducter at the addresses they know. Give the new computer one of those (point
your domain at it), or open its new address on each device once.
