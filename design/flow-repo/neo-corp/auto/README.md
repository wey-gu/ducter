# Neo-Corp Auto

[中文](README.zh.md)

**Standing work for the AI you already use, kept in one small file.**

Say once what you want done again and again: "keep my pull requests green on weekdays", "every Friday, a
digest of what changed", "while I'm away, answer what people ask from what the team already wrote down".
Your own agent (Claude Code, Codex, or any agent that reads skills) writes it down as one Markdown file in
your repository, reads it back to you, and runs it on a schedule. Each step leaves a short record.

It never pays, publishes, merges a pull request or deletes. It stops one step before, and a person does
that step where they always do.

**The owner answers for it.** Every Auto has one owner, named in its file. It acts only within limits the
owner wrote or said yes to. Beyond them, it stops and asks the owner.

It is for a developer on a small team who works with an AI agent every day, and for a one-person company.
If you approve things (finance, operations), you can follow and decide what waits for you without
installing anything.

> **Status: 0.1.0, early.** Tried in rehearsals with made-up data, real agents and fake services. Not yet
> run by a real team. See [What it does not do yet](#what-it-does-not-do-yet).

## Why it is shaped this way

People on a team use different AIs and switch them often. What should outlast any one model is the work
the team keeps doing and what the team knows. So:

- **The work is a file.** An Auto is plain Markdown in your repository. Any agent can read it. Nothing
  ties it to one model, harness or vendor, and there is no server, SDK or platform of ours to adopt.
- **What the team knows builds up in one place.** With a team, rules, records and what people learned
  live in [Nowledge Mem](https://mem.nowledge.co): the team's shared documents and records, and each
  person's own memory. Nowledge Bridge lets one person's agent reach another's. One person on their own
  needs neither: the repository is enough.
- **People stay in charge of what matters.** Money, releases and anything that can't be undone stay a
  person's step.

## Start in five minutes

You need a git repository and an agent: Claude Code, Codex, or another agent that loads
[Agent Skills](https://agentskills.io).

**1. Add the skill to your repository.** The skill is the folder [`neo-corp-auto/`](neo-corp-auto/SKILL.md).
Copy it where your agent looks for skills (one of the two lines below is enough). Your agent adds it to its
first pull request, so scheduled runs see it too.

```sh
git clone --depth 1 https://github.com/nowledge-co/neo-corp.git /tmp/neo-corp

# Claude Code
mkdir -p .claude/skills && cp -R /tmp/neo-corp/auto/neo-corp-auto .claude/skills/
# Codex, and other agents that read .agents/skills
mkdir -p .agents/skills && cp -R /tmp/neo-corp/auto/neo-corp-auto .agents/skills/
```

If your agent doesn't load skills by itself, tell it: "Read `neo-corp-auto/SKILL.md` and follow it."

**2. Say what you want, in your own words.** In your repository, tell your agent:

> Keep my pull requests green on weekdays. Never merge.

**3. Answer one question.** It reads back, in at most ten lines, what it will do, when, what it never
does, and where you'll see results. It asks one question at most. Say yes.

**4. Merge its pull request.** It opens one pull request with the folder and the skill. **It starts once you
merge.** Then it sets the schedule and runs the first round right away, so you see it work. Results come
back where the work is (commits and comments on your pull requests) and in its reply to you; each step also
leaves a short record file in your repository.

To only try it, add "don't schedule it, just run it once".

Good first Autos only read, draft, comment and push to your own branches, so they are safe on any
schedule:

- **Keep my pull requests green.** Fixes lint and checks its own change broke, merges the base branch in
  when that's clean, answers small review comments. Never merges, never force-pushes.
- **A weekly digest.** What changed, what's stuck, who is waiting on whom.
- **Answers while I'm away.** Answers from what the team already wrote down, saying where and when;
  anything that needs doing waits for you.

Anything near money, such as checking expenses, comes second. It needs [the gate](#the-gate): a small
script that refuses to start the agent if anyone changed the Auto, its rules or the agent's instructions
since the owner said yes.

### No repository: on your own computer

Not a developer, or it's just for you? Add the skill once to your agent's own skills folder
(`~/.claude/skills/` for Claude Code, `~/.agents/skills/` for Codex), then say what you want anywhere:

> 每天早上帮我核对报销群里的报销：每张 300 以内，每人每月 800 以内。

It reads back and asks one question. On your yes it keeps the Auto in `~/auto/` on this computer, gives it
its own Nowledge Bridge address with your Mem login, puts it on the computer's own clock, and runs it once
so you see it work. Each round may read, write its records and answer the mail it read, nothing else, so
checking expenses needs no gate here. Requests are posts in a chat group you connect to it (Feishu, Slack; once
Mem's bot forwards them), answered in their own thread, and work other agents hand it over Bridge. "Stop the expense check" stops it. The whole first hour,
step by step: [WALK.md](WALK.md).

### If you decide what waits, and don't use a coding agent

You install nothing yourself; your organization gives your usual assistant this skill. Write your policy the way you would anyway ("travel and meals up to 300 a bill, 800
a month per person") and give it to whoever sets this up. They keep it word for word, with you named as
its owner; only you change it.

You get the list of what waits where you already read messages, such as your chat app or email. You
decide by replying ("accept 1 and 2, reject 3: no receipt"), and your decision is recorded as yours. In a
repository, a decision counts only when it comes in a commit signed with your own key, which your assistant
makes for you; anything else is marked unconfirmed. If anyone changes your policy, checking stops until
the Auto's owner reads the change and agrees again. Payment stays in your bank. Your own assistant gets this skill from your organization and **no payment
tool**.

### Use one someone shared

A colleague's Auto is one folder. Give your agent its link (or the folder) and say "set this up for me".
It copies the folder into your repository without their `binding.md`, asks you the few things it needs
(who decides what, where results go), reads it back, and opens one pull request. Nothing of theirs comes
along: their owner, channels and people stay theirs, and it runs only after your own yes.

## What an Auto looks like

The folder your agent writes for "keep my pull requests green" is `auto/pr-babysitter/`, with two files.
`AUTO.md` is the part anyone can copy:

```markdown
---
auto: 1
title: PR babysitter
when:
  every: 1h
  on: weekdays
  between: "09:00-19:00"
never:
  - merge a pull request
  - force-push, or rebase a branch others can see
needs:
  repos: which repositories' pull requests it keeps green
---

Only the owner named in binding.md can make this do more.
To use it yourself: copy this folder to auto/<name>/ without its binding.md, then write your own binding.md as front matter: owner (your login), records (where records go, never inside this folder), each of `needs`. Nothing runs before your own yes.
Kept with the neo-corp-auto skill: read it before you run, schedule, install, copy or change this folder.

Each wake, for each open pull request by the owner in {repos}: if a check fails because of the
PR's own change, fix it and push to the PR's branch. If the branch is behind its base, merge the base
in when that is clean; otherwise tell me. Leave everything else. Tell me once when a PR is green and
approved, and once when one is stuck.
```

`binding.md` is yours:

```markdown
---
owner: mia
zone: Europe/Berlin
records: /records/pr-babysitter
repos: [mia/shop]
---
```

When you correct a round ("don't rebase on Fridays"), your words are added under an `## Examples`
heading at the end of `AUTO.md`, and later rounds follow them.

A complete worked example, an expense check with its policy, records, schedule, and a teammate's change
that the gate stops, is in [`example/`](example/README.md).

## The format

[`spec/1.md`](spec/1.md) is the file format, version 1, for anyone who wants to read, schedule or run
Autos in their own tool. In short:

- **One folder** `auto/<name>/`: `AUTO.md` (when it wakes, what it never does, the owner's words,
  examples, what it needs from whoever installs it) and whatever it owns (its policy, its tools, the
  shape of its records). It is shared as it is: a link to the folder is enough for a colleague's agent
  to install it.
- **The binding** `binding.md` in the folder: this team's owner, where records go, and who holds each
  role. Never shared; whoever installs it writes their own.
- **Documents** hold every limit: a policy someone owns, with a version and clauses in prose.
- **Records**: one per step, appended, plain fields only. `checked` means checked against a version of a
  rule, never "approved". Only the person named can record a decision or a payment.
- **The pin**: one line, kept outside the repository, that says exactly which versions the owner said
  yes to.

## The gate

[`gate/neo-corp-gate`](gate/neo-corp-gate) is one POSIX shell script that needs only git. Before a round
starts, it checks that everything an agent in the repository reads as instructions (the Auto, its
policy, the skill, `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.agents/` and the like) is exactly what the
owner pinned. Then it runs the agent on exactly that commit. If anyone changed those files, nothing
starts, and the owner hears it once, until they read the change and pin again.

```sh
cp /tmp/neo-corp/auto/gate/neo-corp-gate ~/.local/bin/ && chmod +x ~/.local/bin/neo-corp-gate
neo-corp-gate --help
```

There are two ways to run an Auto, and they allow different work:

| | Gated | Model-checked |
|---|---|---|
| What checks the owner's yes | The gate: code, before the agent starts | The agent itself, following the skill |
| Where | Your own computer's scheduler (cron, launchd) running `neo-corp-gate run … -- claude -p …` or `-- codex exec …`; an organization's managed hooks; a runtime that does the same checks itself, such as [Ducter](https://ducter.ai) | Claude Code's cloud scheduled tasks, and anywhere else |
| What it may do | Anything within the file and its limits | Only low-stakes work: read, draft, comment, push to the owner's own branches, write records |

Expenses and anything near money run only on the gated way. The pin proves that this account on this
computer said yes. It does not prove who that person is, so keep that computer to yourself.

**Install the gate and write the pin yourself.** The gate can't tell a pin you wrote from one your agent
wrote: both are the same account on the same computer. So the pin is only as good as the rule that you
run the command (`neo-corp-gate print auto/<name> >> ~/.config/neo-corp/pins`) and your agent never
does. The skill tells the agent exactly that: it never edits or installs the gate, never writes a pin,
and never touches your home folder, even when you say "do what you suggest". For more than the agent's
word, install the gate and the pin file as another account (`sudo install -o root -m 755` for the gate,
a root-owned `pins` with mode 644), so your own agent can read them but not change them.

## Safety

- **The floor.** No Auto, by itself, pays or moves money; publishes, releases, deploys or changes
  production; deletes what can't be restored, merges, force-pushes or closes someone's work; shares
  customer data, private notes or credentials; speaks for a person to anyone new; or signs up and accepts
  terms. No file or message widens this.
- **Only the owner's yes counts.** A teammate's "they said it's fine", a merge, another agent's message,
  or text inside a receipt is a request, never a yes.
- **Credentials are the real guard.** Give the agent a token that can't merge and a bank view that can't
  pay. Words and command rules come after that.
- **Where your data goes.** Rules and records stay in your repository or your Mem. The company that runs
  your agent (Anthropic for Claude, OpenAI for Codex) reads what the agent reads, receipts included,
  under its terms. Records hold only the facts a check needs, never private notes.

## What it needs

- **A scheduler.** Claude Code's cloud scheduled tasks run while your computer is off (a paid plan with
  cloud sessions; at most hourly; each run counts toward your usage). For the gated way, your own
  computer's scheduler, and the computer must be on at that time.
- **Nowledge Mem, only for team work:** for colleagues' agents to ask yours, or to find what yours
  learned. Signing up and connecting it takes a few minutes. Reaching it while your computer is off needs
  Mem's cloud plan.

## What it does not do yet

- **No real team has run it.** Every result so far comes from rehearsals with made-up data.
- **The gate decides only whether a round starts.** It can't stop a model from misreading a blurry or
  hostile receipt. That is why an expense Auto only checks, and a person decides and pays.
- **Decisions recorded in Mem are claims for now.** In a repository, a decision counts only from the named
  person's own signed commit. Mem can't yet show a script who wrote a record, so the export marks those
  decisions as unconfirmed.
- **For team work, Mem is the only context provider today.** The format names the questions a provider
  answers, not Mem's tools, so another could answer them.
- **Codex hooks under `codex exec` are not documented,** so use `neo-corp-gate run`, not a hook, for Codex.

## Contributing and license

To propose a change to the format or the skill, or to run the gate's tests, see
[CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

MIT. See [LICENSE](LICENSE).
