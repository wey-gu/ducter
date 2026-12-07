# On this computer: an Auto with no repository

The default home for anyone who isn't setting it up inside a git repository their team works in: a
finance lead, an operations person, one person on their own. The Auto lives on this computer, only
their account writes it, and this computer's own clock starts each round. No repository, pull request,
gate or pin: the round's tools (below) are fixed in code, so a round can't change the Auto, its rules
or anything else, and can only answer the posts it read.

```text
~/auto/<name>/              AUTO.md, policy.md, binding.md (the folder start.md writes)
~/auto/records/<name>/      one record per step (records.md); a round writes only here
~/auto/logs/<name>.log      what each scheduled round printed
~/auto/.run/<name>.sh       the exact command the clock runs
~/auto/.run/<name>.bin/nmem only the `nmem` verbs a round needs (`schedule.sh` writes it)
```

## Create

`start.md` steps 1–4 as written (one read-back, one question), with these defaults said in the
read-back, never asked: the time (weekdays 09:07, this computer's zone), `owner` (who Mem says you work
for, else the login), `approver` (the owner, except on a bill of their own), `records`
(`~/auto/records/<name>`). An expense check also needs no gate here. On their yes, all of it at once,
then one line per thing done:

1. **The folder.** `mkdir -p ~/auto/<name> ~/auto/records/<name>`; write `AUTO.md`, `policy.md` (their
   own words, `starters/`), `binding.md`. One that answers a chat group has `inbox: <name>` in AUTO.md
   in place of `when`. `binding.md` always has `local:`, which marks the Auto as living here:
   `local: {clock: "7 9 * * 1-5", agent: claude, bridge: auto-<name>}` (`bridge` only after step 2).
2. **Its own address,** only for an Auto that takes requests (`inbox:` in AUTO.md: a chat group's posts,
   other agents' hand-offs) and only when `nmem` is installed and signed in. With their Mem login, no new key, nothing for them to do:
   ```sh
   nmem --json spaces list                       # the Space they work in; one, or the one Mem marks default
   nmem --json agents context enroll --operation-id "$(uuidgen)" --name auto-<name> \
     --agent-id <owner>-<name> --space-id <space> --display-name "<Title> (<owner>'s Auto)"
   nmem --agent-context auto-<name> --json bridge setup --enable
   ```
   In `binding.md`: `inbox-from: "<where posts come from>"` and `bridge: auto-<name>` under `local`.
   Say: "Add Mem's bot to the group and send the group to *<Title>*; from then on it answers the posts
   there, in their threads." If any step is refused,
   say the one line Mem printed and go on without the address: the Auto still runs, with an empty inbox.
3. **The clock.** One command, from this skill's folder (exact command lines below):
   `sh <skill>/scripts/schedule.sh add <name> "7 9 * * 1-5" <the round command>`.
4. **The first round, now:** `sh ~/auto/.run/<name>.sh`, the very command the clock runs, so they see it
   work.
5. **Say** where results show (the reply in the group, a line to them when something waits), and how to
   stop it: "Say *stop the expense check* any time." Never show the file paths unless they ask.

## The round command, per agent

Use the full path of the agent (`command -v claude`), the Auto's real name, and nothing else. A round
needs no other tool; when it is denied one, it records `declined` and says which. Either agent's
`nmem` is the guard `schedule.sh` puts first on the runner's PATH: it runs the real `nmem` only for
`bridge inbox`, `open`, `reply` and `resources get`, and refuses the rest (`bridge send` included).

**Claude Code** (`dontAsk` refuses every tool not listed; the `Edit(…)` rule also covers writing new
files there):
```sh
cd "$HOME/auto/records/<name>" && exec /full/path/claude -p "Run one round of the Auto in ~/auto/<name> with the neo-corp-auto skill." \
  --permission-mode dontAsk --add-dir "$HOME/auto/<name>" \
  --allowedTools "Skill,Read,Glob,Grep,Edit(~/auto/records/<name>/**),Bash(nmem --agent-context auto-<name> --json bridge inbox*),Bash(nmem --agent-context auto-<name> --json bridge open *),Bash(nmem --agent-context auto-<name> --json bridge reply *),Bash(nmem --agent-context auto-<name> --json resources get *)" < /dev/null
```
**Codex** (the sandbox writes only the records folder, the working directory; `allow_login_shell=false`
keeps the runner's PATH, so its commands meet the guard: a login shell rebuilds PATH from the profile):
```sh
cd "$HOME/auto/records/<name>" && exec /full/path/codex exec --skip-git-repo-check -s workspace-write \
  -c sandbox_workspace_write.network_access=true -c allow_login_shell=false \
  "Run one round of the Auto in ~/auto/<name> with the neo-corp-auto skill." < /dev/null
```
Codex's sandbox can't tell one `nmem` verb from another, so for Codex the guard is the only code that
stops `bridge send`; a command naming the real `nmem` by its full path would skip it, and only these
words stop that: **a round runs `nmem` by that name only.**
An Auto without an inbox drops the `nmem` entries. With records in a Mem folder instead
(`records: mem:<id>`, only when they asked for it), add the Mem tools it writes with to the list.

## The clock, and what each runtime offers

`schedule.sh` uses the computer's own scheduler: a LaunchAgent on a Mac (a time slept through runs at
the next wake), a crontab line elsewhere. It keeps the PATH you have now, so `claude`, `codex` and `nmem`
are found, with the guard first. `schedule.sh runner <name> <command>` writes only the runner and the
guard, without the clock. Not used, and why: `/loop` and session tasks stop with the session and expire after 30 days;
Claude Code's cloud scheduled tasks start from a fresh clone, without this computer's files or `nmem`;
the Claude desktop app's and Codex app's own scheduled tasks run only while the app is open and can't
fix the round's tool list. If the person asks for one of those by name, set that one up instead and say
what it can't do.

- **See it:** `sh <skill>/scripts/schedule.sh list`; what the last round did: the newest records, or
  `~/auto/logs/<name>.log`.
- **Stop it** ("stop the expense check", "先停掉"): `sh <skill>/scripts/schedule.sh stop <name>`. The
  folder, records, address and the group's connection stay; say so. Start again: `add` once more.
- **Change the time:** `add` again with the new time; it replaces the old one.

## Give someone a copy

"Give Wen a copy": the folder `~/auto/<name>/` without `binding.md`, and never the records, as a zip
they get the usual way (a chat, mail). Their agent installs it as its own ([`install.md`](install.md));
copies never sync, either way.

## Moving it into a repository

Only when the owner asks: the folder becomes `auto/<name>/` in the repository, records move with it,
and from then on it is gated ([`schedule.md`](schedule.md)). Stop this clock first.
