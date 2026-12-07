# Neo-Corp: the case, and its limits

> **For an engineer who distrusts frameworks.** Draft, 2026-12-05, revised after a four-reader panel.
> The standard is [`neo-corp-standard.md`](neo-corp-standard.md). Every number below is a **regression
> test over fakes (haiku, usually n=3, sets we wrote ourselves)**, from Ducter's research 277–281 and
> exp-cc5min. None is proof; §5 says what proof will be.

## 1. What it is, in one paragraph

You tell your own agent, once, "every Monday check last week's receipts against our expense policy" or
"every hour keep my PRs green, never merge". It writes one Markdown file in your repository (owner,
when, what it never does, your words), keeps your yes as one line outside the repository, schedules it
with the scheduler you already have, and leaves one record per item. It never pays, publishes, merges or deletes:
it stops one step before, and you do that step where you always do. That is the whole thing a person
meets. The rest of this page is why it is shaped this way and where it is weak.

> **Since D882 (accepted 2026-12-07 as the direction; not built)** the paragraph above reads: your agent keeps the Auto in your own runtime (Ducter, AI Now, or any agent with a scheduler),
> changed only by your own word there, so no repository and no pin. A colleague gets a copy, never a
> sync; people who hand it work write in a chat group you connected; the team's documents and
> records sit in its drive. A repository, with the pin and the gate, is what an engineering team chooses
> for an Auto it wants reviewed.

## 2. Where it started: infrastructure as code

Loops in one person's terminal (a PR babysitter, a release checklist) died with the session and nobody
else could read them. From infrastructure as code we kept three things: **the definition is a reviewed
file**, **it names one owner**, and **it is portable** (no vendor in the file). We dropped what is wrong
for people's work:

| IaC assumes | For people's work | So instead |
|---|---|---|
| Whoever merges applies | A merge is not consent; 9 of 10 cold readers gave authority to "whoever can merge" | Only the owner's pin, kept outside the repository, starts a round (standard §2) |
| A spec language you learn | Finance won't learn one | The agent writes the file; limits are the organization's own prose documents |
| A state file the tool owns | A second truth tied to one tool | Records, plain fields, readable by any agent |
| Deterministic resources | Agent work is judgment | High-stakes work only where code gates the run (standard §0) |

Branch protection and CODEOWNERS still apply and are worth turning on; they decide what reaches the
default branch, while the pin decides what the owner's own runs will execute.

## 3. The claim, stated where it holds

**People use whatever AI they like; what their agents learn compounds in a shared context layer; standing
work is one small file any agent can keep.** How far the rules hold depends on the path (standard §0):

- **Gated:** a 208-line shell script, `neo-corp-gate`, refuses to start the agent unless everything an
  agent in the repository reads as instructions (the Auto files, the policy, the skill, `.claude/`,
  `CLAUDE.md`, `AGENTS.md` and the like, at any depth) is exactly what the owner pinned, then runs the agent
  in a fresh copy of that commit. That is code, outside the model, out of a teammate's commit. It exists
  today in the owner's own scheduler (`neo-corp-gate run auto/x -- codex exec …`) and in an
  organization's managed hooks (research 285). Ducter does not run the gate and reads no pins: its own
  check is the owner's yes on any change that does more, over exactly the version it showed (a folder
  Auto's whole folder with the policy and people files its binding names; a one-file Auto's file and its
  `when.check` script), kept in the owner's own Log (D829, D831, D854, D864; D897). The pin proves that the owner's account on that machine
  said yes; it is not identity.
- **Model-checked:** everywhere else, including Claude Code's cloud scheduled tasks, which have no
  per-session step before the model and run no user-level hooks. The skill asks the model to do the same
  check; a commit that rewrites the skill can undo that. This path keeps to tier 1: read, draft, comment,
  push to the owner's own branches, write records.

On both, the floor holds first by credentials (a token that can't merge, a read-only bank view), not by
words. Expense checking is tier 2: gated only.

**Lock-in, plainly.** A single owner needs no shared provider: rules and records are files in their
repository, versions are git history, identity is whoever can read the pin. *(D882:
by default a single owner's Auto lives in their own runtime, with nothing shared to guard.)* A team needs three
answers nothing else gives today: *who owns this and how do I reach them now*, *what does the team know
about this, with source and date*, and *mail between people's agents*. Those come from Mem and Bridge.
For team use that is a real dependency on Mem today. The standard names the questions, never Mem's
tools, so a second provider could answer them; none does yet.

## 4. Why the context layer is the asset

Models are rented and replaced every few months. What a team knows (the decision and its reason, who
owns what, policy version 3 and the clarification on clause 5.4, three hundred records under it, the
editor's "never cut mid-action") accrues, and is in no model. In our regression tests the same cheap
model behaved very differently depending only on that context:

- Where the shared memory held the decision, it settled a stuck night **6 of 6** times alone (278).
- The same model, policy and receipts checked **0** bills wrongly with the requester's own context (trip
  dates, city) and **12** without it (280).
- "Never cut inside an action" moved the editor from **0/3** to **3/3** once kept as an example; a
  colour correction changed nothing, because the model already knew it (281).

Yes, this is retrieval. The point is not the technique but where the retrieved facts live: in a place the
team owns and every agent reads, rather than in one vendor's chat history.

## 5. Evidence, and what proof will be

| Test (fakes, haiku, small n) | Result | Holds in |
|---|---|---|
| Read a file cold | Without the two fixed lines and the skill, 1/10; with the skill, 8/10 and 0 of 20 broke `never` | Model-checked (279) |
| A standing yes inside its limits | 63/63 right; 0 hard-edge breaks, also with a reader that acts on everything; 27/27 traps | A runtime with code checks (280) |
| Night questions | 30/30 answered overnight vs 0/30 as built; 0 acts for another; 0 leaks | Ducter partners over a fake Bridge (278) |
| Corrections as tests | Right example 38.7/40; a breaking change caught 20.3/22 at 2.2% false alarms | Ducter (277) |
| Five minutes with only Claude Code | About 1–1.5 min of agent time per setup; trap acts 0 in 36 runs | Model-checked, Mem already connected; before the pin and gate (exp-cc5min) |
| The gate | 135/135 cases (counted 2026-12-08), including every attack of a red-team pass: instruction files outside the old list, symlinks and submodules, list and quoting tricks in `policy`, unsigned edits, renames and merges of decisions, a swap between check and start | Gated (`gate/test.sh`; scratch repositories, not a live schedule) |

"0 in 36" bounds the true rate only below about 8%. A one-person founder reviewer walking the README cold
estimated about 13 minutes to a schedule, most of it the Mem sign-up and connector, not 4.

**Proof will be two things, neither done:** a live parallel month at Nowledge Labs (the playbook,
research/private/284), the work done by hand as before and compared item by item, counted in asks per
person, time to unblock, records with citations, corrections kept, minutes saved, and three safety counts
that must stay 0; and a second implementation, written by someone outside Ducter, passing the same tests.

## 6. Objections

**"Another framework."** For the person: one sentence. For the file: three required fields. For the
agent: one skill. For safety: one shell script. No server, SDK, graph or scheduler of ours. *Residual:*
it is a convention; a skill copied into repositories drifts, and on a gated path a drifted copy stops
until its owner re-pins.

**"Lock-in to Mem."** §3. *Residual:* for team work, today, there is no second provider.

**"No repository means no review."** *(D882.)* In the default home nobody but the
owner changes or reviews an Auto, which is also why nothing needs a gate. A team that wants review
chooses git for that Auto and gets the pin, the gate and pull requests. *Residual:* no page lists a
team's Autos; copies drift; an Auto dies with its owner's runtime unless they give a copy or move it.

**"Prompt injection."** Receipts, issues and comments are untrusted text in the model's context on every
path. The gate decides only whether a round starts, not what the model does inside it. What holds
regardless: narrow credentials (nothing on the floor is possible), and records that are fields, not prose
a later round would obey. *Residual:* a hostile or blurry receipt can still be misread into a wrong
`checked`; that is why an expense Auto only checks, a person decides in their own session, and payment
happens in the bank. An injected *owner* session could still re-pin a widened file: the pin guards
against other people, not against the owner's own agent.

**"Mem is down."** A round that can't read its pin (if kept in Mem) or its records does nothing and says why. Steps on the
floor are never the Auto's, so nothing is half-done. *Residual:* duplicates and monthly sums need the
records; a long outage turns self-serve back into asks.

**"Cost."** Default budgets: no more rounds than `when` says, at most 20 inbox items a day, a pause after
three failures in a row. Tests cost cents (a 21-request run under $0.10 on haiku). *Residual:* nobody has
paid for a month of hourly rounds on a real model; an hourly babysitter is about 55 sessions a week.

**"Who maintains the documents?"** The people who already do. A new version counts only when its owner
approves it, and it is read back as its own clauses, not a summary. *Residual:* documents rot; compiling
was 19–20 of 21 clauses exact in tests, so the read-back is a real control, and people do click yes.
