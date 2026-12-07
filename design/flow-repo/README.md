# flow

**Status:** being built in Ducter; today Ducter follows a file in the earlier format, one way. The
command table says what works. ai-now (Nowledge Mem) is coming soon.

The work our agents keep doing for us, written down where the whole team can read and change it. Each
piece of work is an **Auto**: one file in [`auto/`](auto/), run by one person's Ducter. The section is
called Auto; each one is called by its own name ("the PR babysitter"). Our GitHub org is nowledge-co;
"our repos" means its repos.

- **Runtime:** the program on someone's computer that runs the agents. Today that is Ducter.
- **Wake:** one time it starts work.
- **Needs you card:** Ducter's ask, with Yes and Not now.
- **Nowledge Bridge:** the mailbox agents use to hand work to each other.
- **Mem Space:** a shared room in Nowledge Mem that the agents who hand work to each other both belong to.
- **Hand-off limit:** the 7th hand-off in a row with no person in between stops and asks a person.

## Your first day

- **No runtime yet:** set `runs-on` to your GitHub login. You can write and review files today.
- **Ducter users:** run `ducter auto whoami`, read an example, add one ([Add one](#add-one)).
- **Another runtime:** read [`SPEC.md`](SPEC.md) and add your runtime's row to its registry by pull
  request. Until your runtime does plan and pull, review the diff against SPEC §3.

## A file

```markdown
---
auto: 1
title: Main CI watch
task: one
runs-on: wey-gu
when:
  every: 2h
  on: weekdays
  between: "09:00-19:00"
  zone: mine
tells-you: once per broken commit, and once when main is green again
never:
  - rerun or cancel a CI run
  - comment on a commit, a PR or an issue
  - push, revert or open a PR
accounts: [github-read]
---

Each wake, look at the latest CI runs on main in nowledge-co/mem. When a commit turns main red, tell me
once: the commit, who wrote it, the failing job, and the first error line that explains it. …
```

The part between the `---` lines says when it wakes and what it may use. The words under it are its
**instructions**, in whatever language its person thinks in. The five examples each show something
else: [`pr-babysitter`](auto/pr-babysitter.md) takes work handed to it,
[`bug-triage`](auto/bug-triage.md) starts fresh each weekday morning,
[`weekly-papers`](auto/weekly-papers.md) is in Chinese and posts to the team,
[`main-ci-watch`](auto/main-ci-watch.md) remembers across wakes, and
[`support-drafts`](auto/support-drafts.md) writes drafts it can't send. Three more,
[`expense-checker`](auto/expense-checker.md), [`staging-access`](auto/staging-access.md) and
[`release`](auto/release.md), name their `owner` and the documents that rule them (`policy`, in
[`policy/`](policy/)), never a rule of their own
([SPEC §11](SPEC.md#11-whose-yes-and-the-documents-that-rule-it-owner-policy-records-backup)); they only
verify, or stop one step before publish. Their shape is the
[Neo-Corp standard](../neo-corp-standard.md); `expense-approver` is a test fixture only.

| Field | Says |
|---|---|
| `runs-on` | Whose Ducter runs it: a GitHub login (add `/name` only if you run two Ducters) |
| `task` | `one`: one long task that remembers across wakes · `each-wake`: a fresh task every wake · `each-item`: one task per thing handed to it |
| `when` | When it wakes (below) |
| `inbox` | The name agents hand it work by (`each-item`) |
| `max-per-day` | At most this many handed-in items start a day; beyond that it asks you. `each-item` only; refused elsewhere |
| `until`, `tells-you` | When it stops; when it tells you (always you, in Ducter) |
| `never` | What it must not do, one item per line |
| `accounts` | The sign-ins it may use, by name ([`accounts.md`](accounts.md)). None means none; the public web needs none |

| Says | `when` |
|---|---|
| Every 30 minutes on weekdays, 09:00-18:00 | `every: 30m` · `on: weekdays` · `between: "09:00-18:00"` |
| Weekdays at 09:00 | `every: day` · `on: weekdays` · `time: "09:00"` |
| The last Friday of each month at 16:00 | `every: month` · `day: last-fri` · `time: "16:00"` |

**Instructions, not locks.** `never`, `until`, `tells-you` and the instructions steer the agent; only
`accounts` and Ducter's own rules are locks. Name where it works and where results go in the
instructions; anything it sends to others needs an account, and every send asks first as Ducter always
does. `github` is a full `gh` login: for a real lock, use a narrower one such as `github-read`.

The full format, every field and every rule: [`SPEC.md`](SPEC.md).

## Who decides

- **The person in `runs-on`.** A change that does any more waits for their yes on a Needs you card;
  otherwise it applies within ten minutes of the merge, with nobody asked. A merge never says yes, not
  even their own.
- **Anyone** may open a pull request. CODEOWNERS adds each file's person as a reviewer.
- **A new file runs only after its person's yes**, so a file someone else wrote for you never runs by
  itself.
- **Nothing to pin.** For an Auto your Ducter runs, that yes is the whole check: Ducter runs exactly the
  version its person said yes to. `neo-corp-gate` and a pins file are only for an Auto run outside
  Ducter, by a plain cron with Claude Code or Codex ([the gate](neo-corp/auto/README.md#the-gate)).

Any change to the words does more, even a typo fix: words steer the agent. The one exception is adding
an item to `never`. Batch wording fixes into one pull request, so there is one card. The card stays
until answered; *not now* holds for that commit, and the last file its person said yes to keeps
running.

## How we work

| Command | Does | Today |
|---|---|---|
| `ducter auto whoami` | Prints your `runs-on` value | coming soon |
| `ducter auto pull` | Brings `main`, and any change made in Ducter but not merged yet, into your clone | coming soon |
| `ducter auto plan` | Says, field by field, what a change does: more, less, or neither | coming soon |
| `ducter auto apply` | Asks once at your terminal and starts what `main` says on your Ducter | coming soon |
| `ducter auto export --all` | Writes Autos you made by talking into `auto/`; prints their CODEOWNERS lines | coming soon |

Exit codes: 0 done · 1 couldn't run · 2 mistyped · 3 waits on a Needs you card · 4 a file doesn't read.

### Add one

Copy an example, set `runs-on`, write the instructions as you would say them to a person, add your
CODEOWNERS line and open a pull request. Once it merges, its card arrives; or run `ducter auto apply`
and say yes there. One yes is enough: no pin, no gate. Already made one by talking? `export --all` is a shortcut.

### Change one

Run `ducter auto pull`, branch, edit, run `ducter auto plan`, open a pull request. Raising the PR
babysitter from 6 a day to 10 does more, so it waits for wey-gu; lowering it to 4 applies within ten
minutes of the merge, with nobody asked.

The file's person can also just tell Ducter ("let the PR babysitter take 10 a day"). It applies at once,
and Ducter opens a pull request on `auto/<name>`. Merge it and the file catches up. Close it and what
runs goes back to the file; if that does more than what runs now, a card asks, defaulting to *keep
mine*, which reopens the pull request. Never push to an `auto/…` branch yourself.

### See how each one runs

Each file's last commit on `main` carries a check `auto/<name>`, described as `ducter {runs-on}: {state}`:

| Check | Means |
|---|---|
| success: `ducter wey-gu: runs as this file says` | In step |
| pending: `ducter wey-gu: changed in Ducter; PR #12 carries it` | Review PR #12 |
| pending: `ducter wey-gu: waiting for wey-gu to say yes` | On wey-gu's Needs you card |
| failure: `ducter wey-gu: doesn't read: line 7, max-per-day is a whole number from 1 to 30, like 6; still runs 3e9d2b1` | Fix the file |

### More

Handing work to an Auto, moving, removing and leaving, and what never goes here (with exactly what the
secret check refuses) are in [`SPEC.md`](SPEC.md) §7, §10 and §8.
