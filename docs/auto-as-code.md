---
title: Auto as code, for teams
description: Keep the work Ducter does on its own in one repository your team reviews, and change it from Ducter or from git.
order: 6.5
---

# Auto as code, for teams

> **Coming soon.** This page describes how a team will keep this work in a repository. Today the things
> Ducter keeps doing on its own are under **Tasks › Auto**, and what works now is one file per
> helper or routine, read one way: see
> [Its rules in a file your team reviews](on-hand.md#its-rules-in-a-file-your-team-reviews).
> The `ducter auto` commands, changing a file by talking, and the checks on GitHub are not built yet.

An **Auto** is work Ducter keeps doing without being asked again: it takes each pull request it is
handed and follows it until it can merge, sorts new bugs every weekday morning, or writes the team a
reading list every Friday. The section is called Auto; each one is called by its own name, like "PR
babysitter".

A team can keep them in one repository: one file each, which everyone can read and change by pull
request. Each person still runs their own Ducter. The format isn't Ducter's own; other programs that
run agents can read the same files (Nowledge Mem's ai-now is coming), and a file another one runs is
shown in Ducter as run by it and never run here.

## One file, one person

```markdown
---
auto: 1
title: PR babysitter
task: each-item
runs-on: your-login
inbox: pr-babysitter
max-per-day: 6
tells-you: when a PR can merge, or when it is stuck
never:
  - merge a PR
accounts: [github]
---

For each PR handed to you from any nowledge-co repo: fix failing CI and answer review comments, push,
and keep going until it can merge. When it can merge, or when it is stuck, reply to whoever handed it to
you through Bridge.
```

- **`runs-on`** is your GitHub login: your Ducter runs it. `ducter auto whoami` prints yours. Only your
  Ducter runs it; on anyone else's it is shown and never runs.
- **Only that person's yes lets it do more.** Anyone can propose a change by pull request. A change that
  does any more (a higher `max-per-day`, more wakes, another computer, new instructions) waits on a
  **Needs you** card in Ducter for that person; otherwise it applies within ten minutes of the merge,
  with nobody asked, and work already started keeps going. A merge never says yes, not even their own.
- **A new file runs only after its person's yes**, on a Needs you card or at `ducter auto apply`; one
  yes is enough. A file someone else wrote for you never runs by itself.
- **`max-per-day`** caps how many handed-in items start in a day (`each-item` only); beyond it, it asks
  you. A timed Auto is bounded by its `when`; a cap on what one run produces goes in `never`.
- **A change to the words** (`tells-you`, `until`, `never`, the instructions) **does more, even a typo
  fix or one that reads as quieter.** These words steer the agent, and an agent can open a pull request
  as you. The one exception: adding an item to the `never` list does less. Batch wording fixes into one pull
  request, so there is one card.
- **When it wakes:** `every` (`day`, `week`, `month`, `30m`, `2h`), `on` (`weekdays` or `[mon, thu]`),
  `time`, `between: "09:00-18:00"` for a rhythm, and for a month `day: 15`, `last` or `last-fri`.
  Waking at any new time does more; fewer wakes do less; moving the clock (`09:00` → `08:30`) is
  neither and applies within ten minutes of the merge, with nobody asked.
- **The card** stays until its person answers. *Not now* is remembered for that commit and never asked
  again for it; the next change to the file asks afresh. Meanwhile it keeps running the last file its
  person said yes to.
- **An account is only as narrow as its sign-in.** `github` as your full `gh` login can do anything
  that login can; `never` is the brake. For a real lock, sign in with a narrower account under its own
  name, such as `github-read`.
- **Instructions, not locks.** `never`, `until` and `tells-you` are instructions to the agent; only
  `accounts` and Ducter's own rules are locks. So the repos an Auto works on are named in its
  instructions ("from any nowledge-co repo"), and what it *can* touch is set by `accounts`:
  `accounts: [github]` means "use this computer's GitHub sign-in"; no `accounts` means no sign-ins, and
  reading the public web needs none. `tells-you` is always to you, in Ducter; anything sent to others
  (a channel, a mail) is named in the instructions, uses an account, and asks first like every send in
  Ducter. A file holding a key, such as
  `api_key: 9f8e7d6c5b4a3f2e1d0c`, is refused; the words "uses a GitHub token" are fine.

## Your first day

- **No Ducter yet:** your `runs-on` is your GitHub login. You can write and review files; nothing of
  yours runs until Ducter is installed. Then run `ducter auto whoami` to confirm.
- **Ducter user:** run `ducter auto whoami`, read one file, and add one. Write it by hand, or, for
  something you already made by talking, let `ducter auto export --all` write it for you.

## Change it where you are

**In Ducter, if it's yours.** Say it ("let the PR babysitter take 10 a day") or change it on its page.
It applies at once, and Ducter opens a pull request with just that change. Merge it and the file catches
up; close it and the Auto goes back to what the file says.

**In git, if it's anyone's.** Start with `ducter auto pull`, so you edit what really runs. Then branch,
edit, and run `ducter auto plan`: it says, field by field, what does less and what does more.

## The commands

| Command | What it does |
|---|---|
| `ducter auto whoami` | Prints your `runs-on` value |
| `ducter auto pull` | Brings into your checkout what each one really runs. Never commits, never touches a file you've edited |
| `ducter auto plan` | Says what merging your branch would do, and whose yes it needs. Changes nothing |
| `ducter auto apply` | Starts following the files on your computer, after one question |
| `ducter auto export --all` | A shortcut: writes each Auto you made by talking that has no file yet into `auto/`, and prints its CODEOWNERS lines |

| Exit | Means |
|---|---|
| 0 | Done |
| 1 | Couldn't run |
| 2 | Mistyped |
| 3 | Something waits on a Needs you card |
| 4 | A file doesn't read |

You need `ducter auto apply` when you add one or move one to you. After that, a merged change that does
less applies within ten minutes of the merge, with nobody asked.

After your yes, `ducter auto apply` says what it did, for example
`Done: 1 now follow their files. 2 already followed their files. 1 wait for your Go in Ducter.`
A file that couldn't be bound gets its own line saying why.

## Seeing how each one runs

On GitHub, each file's last commit carries a check named `auto/<name>`, described as
`ducter {runs-on}: {state}`, for example:

`ducter wey-gu: runs as this file says`

The state says it runs as written, it was changed in Ducter (with the pull request that carries it), it
waits for its person, the file doesn't read (and why), or it is paused.

## When a file doesn't read

The Auto keeps running on its last good version, and you get one card under **Needs you** saying why in
plain words, for example *line 7, max-per-day is a whole number from 1 to 30, like 6*, or *its
instructions are 8412 characters long, and the most is 8000*. Tap **Open a pull request that fixes it**
and Ducter starts one task that drafts the fix as a pull request for you to review and merge; **Leave it**
does nothing. Once a commit fixes the file, it is read within ten minutes.

Instructions longer than 2000 characters still read: the merged file takes effect like any other, and
the Auto's page gets one quiet line with the count, for example *Its instructions are 2408 characters
long, more than the 2000 suggested; it runs on this version all the same*. Every run reads the
instructions whole, so long detail is better kept in a policy document the Auto names.

## What never goes in the repository

Keys and passwords; your conversations; what an Auto read, found or asked. Those stay on your computer.
Ducter writes only those checks and its own pull requests, and never commits to your main branch. It
writes only after you allow it for that repository, and only to a repository an Auto of yours follows.

If GitHub refuses a write (a lost permission, an outage), Ducter tries again by itself. After three
tries in a row it tells you once, under **Needs you**, with **Try again**; your Auto keeps running
meanwhile.

## When a file is deleted, or someone leaves

Deleting a file pauses its Auto and asks its person once whether to end it. If that person's GitHub
account loses the repository, theirs pause too. To move one to someone else, change `runs-on` in a pull
request; the new person runs `ducter auto apply`, and the old Ducter stops once the new one has it.
