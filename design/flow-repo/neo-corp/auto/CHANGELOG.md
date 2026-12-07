# Changelog

## Unreleased

- **On your own computer, no repository** (proposed with an Auto's one home): outside a team's git
  repository the skill keeps the Auto in `~/auto/<name>/`, gives it its own Bridge address with the
  person's Mem login, puts it on the computer's clock with `scripts/schedule.sh` (a LaunchAgent on a Mac,
  cron elsewhere; `list`, `stop`), and runs it once. Each round's command fixes its tools (Claude Code
  `dontAsk` with an allow-list; Codex's sandbox), so expense checks run there without the gate.
  `references/home.md`; the first hour walked before and after in [WALK.md](WALK.md).
- An inbox Auto takes posts from a connected chat group (of chat apps, groups and channels only, never a
  person's direct messages) and hand-offs from other agents over Bridge: it reads who and where only from
  Mem's structured fields (`source` for a post, `sender` for a hand-off), attachments with `resources get`, answers each request once with
  `reply` in its thread, starting with the Auto's title, and says nothing to a thank-you. New optional
  `serves:` in AUTO.md says whom it takes requests from; without it, anyone in the connected group and any
  agent that hands it work.
- `schedule.sh` puts an `nmem` guard first on the round's PATH: only `bridge inbox`, `open`, `reply` and
  `resources get` reach the real `nmem` (the code stop on `bridge send` under Codex).

- **An Auto is one folder,** `auto/<name>/`: `AUTO.md` and everything it owns (its policy, the shape of
  its records, its tools and tests) are shared as they are; `binding.md` holds one team's owner, records
  and people and is never copied. A colleague installs one by giving their agent the folder's link
  (`references/install.md`). New keys: `until`, `tells-you`, `needs`; `owner` and `records` move to the
  binding. The one-file form is still read.
- The gate takes `auto/<name>` and pins only that Auto's own folder (with its policy and people file), so
  a change to one Auto stops only that one; 27 new tests (135 in all).
- A per-step yes: a release, a merge or a first message may be taken by the Auto on the named person's
  own yes to that exact step, on a gated path only. Paying stays a person's.

- The gate no longer strips the letter t from values on macOS (`[ \t]` in BSD `sed` and `grep` is not a
  tab): owners, policies and signed records with a t in them now pass; tests for them.
- The agent never edits or installs the gate, writes a pin or touches the owner's home: pinning is the
  owner's own command. The README says how to make that hold without the agent's word.
- With Mem: `records: mem:` is a folder id; how to find a folder the person names; a `decided` goes in
  the records folder, never a memory; the exact Bridge commands for an `inbox:` Auto, and what `mine`
  does not mean (`references/inbox.md`).
- The skill now loads when the owner settles one thing an Auto asked ("kai 那笔 420 按 300 接受，记下来",
  "decline the Figma one", "taxi 那笔我付了"), so the decision lands as a `decided` record in the records
  folder, not in the agent's own memory (the live rerun: 0 of 5 before).

## 0.1.0 (2026-12-05)

First public release.

- The `neo-corp-auto` skill: start an Auto from one sentence, run a round, take a correction, record and
  export decisions, explain or dry-run someone else's Auto. Templates for a PR babysitter, a release check,
  answers while you're away and an expense check.
- The file format, version 1 (`spec/1.md`): the Auto file, the owner's pin, documents and the floor,
  records, two tiers.
- `neo-corp-gate`: checks the owner's pin over everything an agent reads as instructions, then runs the
  agent on exactly the checked commit. POSIX `sh` and git, with regression tests in `gate/test.sh`.
- A worked example: an expense check, gated, with Codex.
