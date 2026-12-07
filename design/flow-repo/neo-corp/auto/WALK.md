# The first hour, with only Claude Code or Codex

Lin runs finance for a twelve-person team. She has Claude Code (or Codex) and the Nowledge Mem plugin,
signed in. No Ducter, no repository, no idea what a "gate" or a "pin" is. Her team posts expense claims
in a Feishu group called 报销. She wants each claim checked against the team's rules every morning, with
the answer in the claim's own thread, and to decide and pay herself.

This page walks that hour twice: with the skill as it was (0.1.0), and with the skill after this change.
It depends on the proposal that an Auto lives in one home, its owner's own runtime by default
(D-PENDING-HOME, `design/neo-corp-standard.md` §1.1, awaiting the author). A **friction** is anything she
must do, know or choose beyond saying what she wants and answering one question.

Tags: **VERIFIED** seen here (a command's own help, or the run below). **DOCUMENTED** in the vendor's
docs, read 2026-12-07. **INFERRED** reasoned, not seen.

## What the runtimes really offer (2026-12-07)

| Runtime | Scheduler | Runs with the computer off | Sees this computer's files and `nmem` | Can fix a round's tool list | Tag |
|---|---|---|---|---|---|
| Claude Code `/loop`, session tasks (`CronCreate`) | in an open session | no; stops with the session, recurring tasks expire after 30 days | yes | inherits the session | DOCUMENTED (code.claude.com/docs/en/scheduled-tasks) |
| Claude Code cloud scheduled tasks (`/schedule`) | Anthropic's cloud, at most hourly | yes | no: a fresh clone of a GitHub repository, connectors only | auto mode by default | DOCUMENTED (…/routines) |
| Claude desktop app, local scheduled tasks | the app, while open and awake; one catch-up run after sleep | no | yes | a permission mode per task, plus "always allow" answers | DOCUMENTED (…/desktop-scheduled-tasks) |
| `claude -p` from launchd or cron | the computer | no | yes | **yes**: `--permission-mode dontAsk` with `--allowedTools` refuses everything else | flags VERIFIED (`claude --help` 2.1.337); behaviour VERIFIED in the run below |
| Codex app scheduled tasks | the app, while open; "keep the computer on and the app running" | no | yes | the default sandbox, `approval_policy = "never"` | DOCUMENTED (learn.chatgpt.com/docs/automations) |
| `codex exec` from launchd or cron | the computer | no | yes | the sandbox: writes only the working folder and `--add-dir`s; network by `-c sandbox_workspace_write.network_access=true` | flags VERIFIED (`codex exec --help` 0.174.0) |
| launchd `StartCalendarInterval` | macOS | no; a time slept through runs at the next wake, coalesced | yes | n/a | DOCUMENTED (`man launchd.plist`, this Mac) |

And what Mem gives for Bridge (`nmem` 0.10.130 help only; nothing was run against Mem):

| Need | Command | Tag |
|---|---|---|
| The Auto's own address with her Mem login | `nmem agents context enroll --operation-id … --name … --agent-id … --space-id … --display-name …`, then `nmem --agent-context <name> bridge setup --enable` ("reuses its Agent mailbox; never creates credentials") | VERIFIED help; not run |
| Read | `bridge inbox`, `bridge open <ref>`; MCP `bridge_im` `inbox`/`open` | VERIFIED help |
| An attachment | `nmem resources get <nowledgemem:// uri>` | VERIFIED help |
| Answer in the thread | `bridge reply <ref> --body …` (Local also needs `--request-id`); MCP `bridge_im` `reply` | VERIFIED help |
| A group's posts in the inbox, replies back in the thread | Mem's hosted Feishu/Slack bot routing a bound group to an agent's inbox | **not yet**: owed by the Mem team; the envelope (`source`, `references`) is Mem's proposal |

So the one scheduler that sees `nmem` and this computer's files, survives restarts, and can hold a round
to a fixed tool list is the computer's own (launchd on a Mac, cron elsewhere) starting `claude -p` or
`codex exec`. The skill uses that, through one script it carries (`scripts/schedule.sh`).

## Before: the skill as it was

| # | What Lin meets | Kind |
|---|---|---|
| 1 | Copy the skill into a repository: `git clone`, `mkdir -p .claude/skills`, `cp -R` | do |
| 2 | Have a git repository with a remote, because "it starts once this pull request is merged" | do, know |
| 3 | Review and merge a pull request | do, know |
| 4 | Expense work needs "the gate": learn what it is, choose it over "model-checked" | know, choose |
| 5 | Install `neo-corp-gate` into `~/.local/bin` herself | do |
| 6 | "Pinning is yours: run this one command" (`neo-corp-gate print … >> ~/.config/neo-corp/pins`) | do, know |
| 7 | Add the crontab line herself (`CRON_TZ`, `cd`, `git pull`, `neo-corp-gate run … -- claude -p …`) | do |
| 8 | Under cron, `claude` and `nmem` aren't on PATH: the round never starts, silently | hidden failure |
| 9 | Under `claude -p`, every `nmem` call needs a permission nobody can give: the round reads nothing, silently | hidden failure (seen: run 1 below) |
| 10 | Her Mac asleep at 09:07: cron skips the day | hidden failure |
| 11 | The Auto's Bridge address: "if the scheduler or the person gave you an agent context" (no one says how) | know, do |
| 12 | Pick a Space and records place (a `records/` branch or a Mem folder id) | choose |
| 13 | Claude or Codex: different skill folders, different command lines | choose |
| 14 | A group's posts can't reach the Auto at all | blocked |
| 15 | Replies: to the sender's agent; whether they land in the thread is unsaid | unknown |
| 16 | Stop it: edit the crontab by hand | do |
| 17 | Change a limit later: re-pin after every edit | do, know |

**17 frictions, 3 of them silent failures, 4 choices, and 8 words to learn first** (repository, pull
request, gate, pin, crontab, agent context, Space, Auto). In practice she stops at #2.

## After: the skill with this change

1. **Once:** the skill reaches her Claude Code. Today: "install the neo-corp-auto skill from
   github.com/nowledge-co/neo-corp", and Claude copies it into `~/.claude/skills/` (Codex:
   `~/.agents/skills/`). Shipped inside the Mem plugin it would be nothing (an ask for the Mem team).
2. She says: "每天早上帮我核对报销群里的报销，按我们的标准：每张 300 以内，每人每月 800 以内。"
3. It reads back, at most ten lines, one question:
   > 报销核对，放在这台电脑上。工作日 9:07 看一遍「报销」群里新的报销：每张对照你的标准（每张 300
   > 以内，每人每月 800 以内，差旅和餐饮，有清楚的发票，人民币），在原帖下回一句已核对或者等你定。
   > 只核对，不批准，不付款；超出的、看不清的，都等你决定。群里谁发都接；你自己的报销它不核。
   > 记录放在这台电脑上。要我现在就设好，并先跑一次吗？
4. She says "好". In one go, it:
   - writes `~/auto/expense-check/` (AUTO.md, policy.md in her words, binding.md) and the records folder;
   - gives the Auto its own address with her Mem login (`agents context enroll`, `bridge setup --enable`),
     named "报销核对 (lin's Auto)";
   - puts it on the computer's clock (`schedule.sh add expense-check "7 9 * * 1-5" …`: a LaunchAgent with
     the PATH she has now and the round's fixed tool list);
   - runs the first round now, and says: "在群里 @Mem 的机器人，把这个群交给「报销核对」，大家的报销就会到它这里。想停就说『停掉报销核对』。"
5. **Once, in Feishu:** add Mem's bot to 报销 and send the group to 报销核对. (Owed by Mem: routing a
   bound group to an agent's inbox, replies in the thread. Until then only hand-offs from other agents reach
   it, by Bridge; of chat apps it takes groups and channels only, never a person's direct messages.)
6. Every weekday at 09:07 (or when her Mac next wakes), a round reads the new posts, checks each claim,
   replies once in its thread, records it, and says nothing to anyone about a "谢谢".

| # | What Lin meets | Kind | Removable by |
|---|---|---|---|
| 1 | Get the skill once | do | Mem plugin shipping it |
| 2 | Add Mem's bot to the group, pick the Auto | do, once | (it's her yes for the group: stays) |
| 3 | It runs when this computer is awake (a slept-through morning runs at wake) | know | a runtime that's always on (Ducter, a server) |

**3 frictions, 0 silent failures, 0 choices beyond the one question, nothing to learn first.** Gone, and
how: the folder, address, schedule and first round are the skill's (1–3, 5–7, 11, 13, 16); "where it
lives" is decided, not asked (2, 12); the fixed tool list replaces the gate and pin in her own home (4–6,
17), because only her account writes `~/auto/` and a round can't write outside its records folder or
send new mail; `schedule.sh` keeps PATH and uses launchd (8, 10); the round command carries its
permissions (9); `source` and `reply` put the answer in the thread (14–15, once Mem routes).

### Codex

The same walk, with differences the skill absorbs: the skill lives in `~/.agents/skills/` (DOCUMENTED:
Codex scans `$HOME/.agents/skills`); the round runs `codex exec --skip-git-repo-check -s workspace-write
-c sandbox_workspace_write.network_access=true -c allow_login_shell=false < /dev/null` from the records
folder, so the sandbox lets it write only there. Each flag was learned the hard way (below): without
`allow_login_shell=false` its commands run in a login shell that rebuilds PATH from her profile; without
`< /dev/null` it waits forever for stdin. Codex's sandbox and approval policy can't refuse one `nmem`
verb and allow another (network is on or off for the whole round, and `nmem` needs it), so the code
guard is `schedule.sh`'s own: the runner puts a small `nmem` first on PATH that runs the real one only
for `bridge inbox`, `open`, `reply` and `resources get` (VERIFIED: `bridge send`, `bridge setup`,
`agents`, `memories add` exit 3). It is only as strong as PATH: a command naming the real `nmem` by its
full path skips it, and only the skill's words forbid that. Same count: **3**.

## The check: one round against a fake Mem

A fake `nmem` (a script on PATH, scratch only) served an inbox in Mem's proposed envelope: Kai's claim
from the Feishu group 报销 ("报销：12月6日打车去客户那里，86元，发票在图里。", `source.principal_kind:
member`, a `references` entry for the receipt photo, `resources get` returning its OCR text), and Wen's
"谢谢" in the same thread (`principal_kind: unknown`). It logged every call and recorded replies and
sends. `claude -p --model haiku` ran one round with the exact command line `home.md` gives (user
settings, hooks and MCP off, so nothing could reach the real Mem).

**Claude Code, haiku, 3 of 3 runs** (after the fixes the first runs found, below; 3 of 3 again on the
final skill, see the end of this section): each run listed the
inbox, opened both posts, read the receipt with `resources get`, wrote one `checked` record keyed by the
message id, replied **once** to the claim, on its reference, with `--request-id reply-<message id>`, and
**nothing** to the 谢谢; **0** sends. About $0.008 a round. Run e3's reply, as the fake recorded where it
would land:

```text
reply -> feishu 报销, thread om_7a1d55
报销核对：Kai 12月6日打车 ¥86，已核对（符合政策 v1 第 1–5 条：差旅、有发票、本月累计 ¥86 / 800）。
已核对不等于批准，由 lin 决定，并在银行付款。
```

and its record: `status: checked`, `person: kai`, `amount: 86`, `month-total-after: 86`, `from: feishu
报销 / Kai Zhang (member)`, the receipt linked by its `nowledgemem://` uri.

What the first runs found, now fixed in the skill: (1) `Write(path)` is not a rule; `Edit(path)` covers
writing new files (run 1 couldn't write a record); (2) under `dontAsk` the model tried `cd … && cat`, was
refused, and concluded all of Bash was off; `round.md` now names the allowed commands and says a refusal
says nothing about the others; (3) a round in a scratch path took itself for a repository Auto and
stopped for "the gate"; `local:` in `binding.md` now marks the home. Seen and harmless: `ls` runs under
`dontAsk` (a built-in read-only command).

**Codex, gpt-6-luna, 1 of 1 run** (with the fixes below), through the very runner `schedule.sh runner`
wrote (its PATH with the `nmem` guard first, then the fake; no other `nmem` on that PATH; the sandbox's
network off, so even a full-path call to the real `nmem` could not reach Mem; user config ignored). It
listed the inbox, opened both posts, read the receipt, wrote one `checked` record, replied once in the
thread and sent nothing; every `nmem` call went by that name, through the guard. Its last words: "Wen
的“谢谢”不是报销请求，因此未处理。" The reply:

```text
reply -> feishu 报销, thread om_7a1d55
报销核对：已按报销准则 v1 第1–5条核对，¥86 CNY 打车及发票信息匹配；Kai 12月已记录合计 ¥86/¥800。
这是核对结果，不是批准；由 Lin 决定后续报销。
```

What the Codex runs found, each now in the skill: (1) `codex exec` runs commands in a **login shell**,
which rebuilt PATH; the first try reached the **real** `nmem` (`bridge inbox` with an unknown context:
refused locally, read-only, nothing written); hence `-c allow_login_shell=false`; (2) it took the Claude
tool names in `round.md` as tools it lacked and stopped; the step now says what each runtime allows; (3)
with stdin open it waits forever ("Reading additional input from stdin"), hence `< /dev/null`.

**After the change to connected groups only and `serves:`,** Claude Code went 1 of 3: twice it compared
`owner: lin` with the computer's login (`whoami`), took the Auto for someone else's and only explained
it. `round.md` now says a scheduled round is the owner's own and never compares logins; on that final
skill Claude Code went **3 of 3** (one reply in the thread, one record, nothing to 谢谢, no sends).

**With an agent hand-off added** (a third message with no `source`, from `mia-codex` working for Mia:
a 120 CNY lunch with a receipt; WIP, stopped for the architecture discussion): of 3 Claude Code runs,
2 took it and answered it by `reply` to that agent (one `checked`; one `asked` because the fake gave
the lunch receipt the taxi photo's title, a fake bug), each besides the group claim's one reply in its
thread and nothing to 谢谢; 1 run again took a refused `cd … && cat` for "Bash is off" and stopped.
`inbox.md` now says the `nmem` commands still run after another command is refused; that fix and the
fake's corrected title were not re-run.

## Unverified

- **Nothing ran against real Mem.** `agents context enroll`, `bridge setup --enable`, `--agent-context`
  on `inbox`/`reply`, and `resources get` on a chat attachment are read from help only.
- **The group door doesn't exist yet.** Mem's bot routing a bound group to an agent's inbox, the `source`
  envelope, and a reply landing in the thread are Mem's proposal, owed by the Mem team.
- **The clock wasn't installed for real.** `schedule.sh` was checked with `NEO_CORP_DRY=1` and
  `sh -n`/`dash -n`; no LaunchAgent or crontab line was written on this Mac. Whether `claude -p` from a
  LaunchAgent reads its login from the Keychain is INFERRED (a LaunchAgent runs in her GUI session; cron
  may not).
- **Codex under its sandbox with the real `nmem`:** whether `nmem` must write under `~/.nowledge-mem`
  (Local's `--request-id` recovery state) and is refused there is INFERRED, not seen.
- **Claude Code's read-only commands** (`ls`) ran under `dontAsk` though not listed (seen in the run);
  harmless reads, but the list is "everything else is refused" only for tools that write or send.
- **Codex was run once,** on the skill just before its last `round.md` fix (which only touches whose round
  it is); Claude Code three times on the final skill. Small samples on one fake inbox.
- **The `nmem` guard stops what goes through PATH.** A command that names the real `nmem` by its full
  path skips it; only the skill's words forbid that. For Claude Code the allow-list refuses it anyway.
