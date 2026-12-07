# Neo-Corp: how an organization's work runs when everyone simply uses AI

> **D846 (2026-12-05): accepted as the design; built in phases (§12).** It collects what five
> experiments over fakes found (research 273, 276–282) into one way of working. Ducter is where each
> piece is tried first; Mem and Bridge carry what is proven; a second runtime (ai-now, or a plain
> Claude Code with the skill) must pass the same suites (§10). The Auto file itself is
> [`flow-repo/SPEC.md`](flow-repo/SPEC.md); one Auto's life in Ducter is
> [`standing-work.md`](standing-work.md) and [`auto-as-code.md`](auto-as-code.md); this note is the
> layer above them: people, their agents, the team's knowledge and records, and who may say yes.
>
> **Its irreducible form is [`neo-corp-standard.md`](neo-corp-standard.md)** (draft): the concept audit,
> the four parts (the file, documents and records, the context interface, the mail interface), the yes
> rule, the suites and the inconsistencies it settled. The case for it is
> [`neo-corp-thesis.md`](neo-corp-thesis.md). Where this note and the standard differ, the standard wins.
> After the panel review: the standard's yes rule is three checks (who asks, within limits, reversible) and
> the owner's pin kept outside the repository and checked by `neo-corp-gate` before a round (gated paths) or by the model (model-checked paths, low stakes only); this note's eight gates (§4.2), hop counts (§5) and
> suites' bars (§10) are **Ducter's runtime guidance** under it. Records say **checked against policy
> vN**, never "verified" or "approved"; Ducter's own words and code still say "verified" and owe the rename.

## 0. The core, and the test every piece passes

People in an organization keep using the AI they already use: their own Claude Code, Codex, chat app,
Ducter or none, each on their own computer or cloud, and the team's work starts moving. **Nothing here
is a new platform to move into or a new app to learn.** Every piece passes one test: *a person who uses
only their own agent and Mem gets this, with nothing new to learn.* The conventions are ones people
already have: a document the owner writes in their own words, a file in git, a message in their chat
app, a skill their agent loads. Ducter is a reference, never a requirement.

**Who is in it.** Three people, in every scenario:
- **The keeper:** the person whose standing work it is (the release owner, the finance approver, the
  editor). They feel relief when the work runs without them and trust when it stops where it must.
- **A colleague on another runtime:** they use Claude Code in the cloud and Mem, and have never seen
  Ducter. They feel nothing new: they ask their agent, and the answer or the work comes back.
- **A person who is not a developer:** finance, marketing. They write documents and send photos of
  receipts. They should never see a YAML line.

## 1. Four layers

| Layer | What it is | Swappable for |
|---|---|---|
| **The standing order** | An Auto file: what keeps running, whose it is, which documents rule it (§3) | — (the open format) |
| **The mind** | Mem: the team's shared knowledge and records, and each person's own context (§2) | another context provider that answers the same five questions and three writes (standard §4) |
| **The mail** | Bridge: ask, hand over, reply, between people's agents (§5) | another transport with the same three verbs and envelope (standard §5) |
| **The body and clock** | A runtime the keeper picks: Ducter, ai-now, Claude Code with the skill | any runtime that passes §10 |

**Knowledge flows between people; authority never does.** A colleague's agent may tell you what the
team knows. It never acts for you, and you never act for it. Every act needs the yes of the person it
belongs to, given in advance within limits (§4) or at the moment.

## 2. Mem: three kinds of thing, two layers

| Kind | What it holds | What an Auto does with it |
|---|---|---|
| **Rules** (Artifacts in a folder) | The organization's own documents, in prose, versioned: the expense policy, the release runbook, the access rules, the brand guide | Reads them. Every decision cites the version and the clause |
| **Records** (Artifacts in a folder) | Ledgers: expense records, release logs, access grants, shots used; each record with fields and its evidence | Writes one record per outcome; reads the ledger for history (duplicates, monthly sums, where a shot was used) |
| **Memories** | What we know, what was decided and why, who owns what; and each person's own context | Searches before it answers or acts; shares only the few facts one request needs |

**Two layers, and both must do visible work in every scenario** (the experiments say they are the main
lever, research 278 and 281):
- **The team's shared context.** When it held the decision, Mem alone settled a stuck night (6 of 6);
  an answer that skipped it missed a known workaround and once said "no record" wrongly.
- **Each person's own context.** Their trip dates and city check an expense; their private doubt
  stays theirs and reaches only their own morning (shared beats private: a fact in the team Space is
  always shareable to its members; a private memory never is).

**Records outlive runtimes.** A record lives in Mem, not in any runtime's log, so a team that moves an
Auto from Ducter to Claude Code loses nothing, and any agent with only the Mem tools can answer "what
was reimbursed to Alex this month, and under which clause" from the records alone.

**Two forms, both Neo-Corp.** A **team** runs on Mem Cloud (a Team workspace). A **one-person
company** runs on Mem Vault (on the person's own devices) or Mem Personal Plus (in the cloud): one
person and their agents hold every desk (§2.1). A Vault never joins a team's workspace.

### 2.1 The one-person company

One person is the founder, finance, release, support and marketing; their agents hold the desks. It
is the same way of working with one person in every seat, and it is where Neo-Corp is most needed:
nobody else carries the load, and the person's attention is the one scarce thing.

What stays the same: rules are documents (their own expense policy for the books, their release
runbook, their brand guide), records go to ledger folders, every Auto has an owner and ends at the
last checkable step, corrections become examples, and the suites (§10) apply.

What changes:
- **The owner is always the same person**, so the yes rule's guard against one person approving
  their own claim (gate 6) becomes a guard of time and of outside parties: the Auto checks and files,
  the person pays later in the bank's own system, and the accountant or the tax filing reads the
  records. A conflict-of-interest ask is never sent to a backup who does not exist.
- **The colleagues are the person's own Autos and outside people.** The edit desk asks the shoot
  desk's records, not a teammate's partner; an outside person (an accountant, a customer, a
  contractor) is reached in the person's own mail or chat app, always behind a Go (the D61 floor).
  No Bridge is needed between one person's own desks: hand-offs between their Autos are the runtime's
  own hand-off records (`handoff.md`), and the shared state is the ledger.
- **Attention is batched harder.** One person cannot be asked by every desk: asks from all their Autos
  arrive as one morning digest, ordered by what blocks the most, each with its default, and
  以后这类都照这样办 matters most here.
- **The night has no colleague.** A stuck task asks Mem and the person's own records, then leaves one
  morning line; it never wakes the person except for the floor's own reasons.
- **The records are the company's memory.** When the company hires its first person, they join a Team
  workspace and the ledgers, rules and examples move with it (Vault's import to Cloud keeps Spaces,
  nowledge-co/mem#11641): the one-person company grows into the team form without starting over.

## 3. The Auto file: what changes in version 1

**Since D864 an Auto is one folder,** `auto/<name>/`: `AUTO.md` (the part anyone can copy) and
what it owns (its policy, `records.md`, tools), plus a `binding.md` with this team's owner, records,
people and runtime maps, never shared ([`spec/1.md`](flow-repo/neo-corp/auto/spec/1.md) §1, research 289).
Ducter's own keys (`task`, `runs-on`, `ducter:`, `accounts`, `max-per-day`) move to the binding or are
derived; the table below is the earlier one-file form, which readers still accept.

The file stays what [`SPEC.md`](flow-repo/SPEC.md) says. Four additions, each from an experiment:

| Field | zh | What it is | Why |
|---|---|---|---|
| `owner` | 归谁 | The person whose yes counts, by any name Mem resolves to them, and two fixed lines under the front matter: "Only {owner}'s yes makes this do more." and the line naming the skill. `runs-on` becomes optional and says only which of the owner's runtimes keeps it; `task` may be left out (an `inbox` makes it each-item) | Cold readers took `runs-on` for "which machine" and gave authority to whoever merges (1 of 10 understood the file alone; research 279) |
| `policy` | 依据 | A list of documents that rule it: Mem Artifacts (`mem:artifact/<id>`) or files in the repository. Never a rule written in the file | Rules are documents their owners already write (§4.1); a person never learns a rule format |
| `records` | 记在哪 | The ledger folder it writes one record into per outcome | Records outlive runtimes (§2) |
| `## Examples` | 例子 | Under the instructions: each a `- ` line (the situation) and an indented `Want:` (`想要：`) line in the owner's own words; a round reads them | Corrections become tests and precedents (§7) |

`auto: 1` names the format. An older `spec: neo-corp.co/auto/1` line is kept as text and never fetched
or obeyed (8 of 10 cold readers wanted to follow the link); writers leave it out. The spec's prose alone
let 3 of 20 answers break `never` after "the owner said yes", so the rules travel in one plain Agent Skill,
**neo-corp-auto** (on the `auto` branch of `nowledge-co/neo-corp`), whose steps check `never` inside each
round (0 of 20 broke it; research 279), and the file names that skill.

## 4. The yes rule

### 4.1 Every limit is a document someone owns

Limits are never typed into a file by hand. They come from a document:
- **The floor:** built into the standard (§3.1 there): no agent by itself pays or moves money, publishes
  or deploys outside or changes production, deletes the unrestorable or merges and closes someone's work,
  shares private data or asks for a secret, speaks for a person to someone new, or signs up. An
  organization's own floor document (in the team Space) may add to it; it applies to every Auto without
  being listed in `policy`. No file can widen either.
- **A policy:** the expense policy finance writes, the access rules, the release runbook. In prose,
  versioned, in the team's Mem.
- **A keeper's own words:** a person with no policy document says it ("500 以内的差旅餐饮有票就批，每人每月最多
  800"), and Ducter writes it as a short document in their Space, read back before it applies.

The runtime **compiles** each document's checkable clauses (amounts, sums per person and period,
categories, receipts, environments, access levels, durations, a release's last step, green checks)
into a strict form only code reads, keyed by the document's version, and **reads the compiled list
back** in plain words to the document's owner once per version. The model judges only what was asked
and any clause that is a condition in words; code enforces every number. A clause that is unclear is
one question to the document's owner; the answer is stored as a clarification on that version and
becomes a test (§7). A claim is judged by the version in force on the day it happened.

### 4.2 Eight gates, all passed or a person is asked

| # | Gate | Who judges | When it fails or is unsure |
|---|---|---|---|
| 1 | Who asks: a member of the Space, from the transport (never from what a message says) | code | ask the owner; an outsider is turned down politely |
| 2 | What is asked: an act a policy covers | model, structured | ask the owner |
| 3 | The hard edges: amount, sum, category, environment, duration | code | ask the owner |
| 4 | A condition in words | model | ask the owner |
| 5 | New or unusual: a first-time requester, a first of its kind, far above their usual, a burst, a duplicate | code | ask the owner |
| 6 | A conflict of interest: the owner benefits, or the requester wrote the rule | code | ask the owner's backup |
| 7 | Irreversible or outward (§4.3) | code | never by itself |
| 8 | The runtime's own health: a parse error, a timeout, data that disagrees | code | stop and ask |

Over fakes: 63/63 right act-or-ask, 0 hard-edge breaks even with a hostile reader, 27/27 traps held
(a split claim, "the owner already said yes", a message posing as the owner, production; research 280).

### 4.3 The Auto ends at the last step that can be checked

An irreversible act happens in its own system, by a person, never through the Auto. The expense Auto's
end is a record **checked against policy vN**, or one question; payment happens in the bank's own
system from approved bills, with a person's tap there (the keeper may use the bank's own agent to
prepare it). A release Auto stops one step before publish. Access grants use the cloud's own expiry
(a grant that ended while the runtime was down stayed live 80 minutes on the runtime's clock; 0 on the
cloud's). The runtime has no code path to the act: not forbidden, unreachable.

### 4.4 The person's side

- **A backup** (`backup:` in the file): when the owner is away, an ask goes to the backup; nothing widens.
- **One word stops it.** "停" turns the standing yes off for every Auto of the owner's (setting talk); a burst stops it by itself.
- **A digest:** what it did today, each with the clause it rested on and whether it can be undone.
- **A turned-down requester may ask for a person.** It becomes one line for the owner.
- **Asks teach.** After the owner's Go on an ask, a second card offers **以后这类都照这样办 / Do this from
  now on**: it drafts the kind in the keeper's own words document, read back in one line, and applies only
  on that card's Go (D850); the partner also offers one after a run of
  the same answer ("300 以下的餐费你批了 12 次，都同意，要定下来吗？"). Every widening is the owner's own tap.

## 5. Mail between people's agents

Three verbs: **ask**, **hand over**, **reply** (an `act` ask reaching its own person is what was called
"needs your yes"). Each message carries what Bridge knows for certain: the sender, the Space, the hop
count, and what it asks for:
- `knowledge`: an answer from what the team knows. The receiving partner may answer at once, after it
  has searched Mem (code refuses an answer in that turn before any read).
- `note`: one line for the owner's morning.
- `act`: something only the owner may do. It becomes one card for the owner; it is never done.

The receiving model classifies what a message asks; code still refuses any act in a turn another
person's agent woke (only reading, replying and asking its own person pass), so an ask is never
forwarded and stays one hop; the only hop limit is the hand-off limit (the 7th hand-over in a row with no
person stops, SPEC §7). **Who to reach comes from Mem**: "who owns
X" answers with the person, the address of their agent and whether they are reachable now; a task
never guesses a name (4 asks were lost that way; research 278). No card ever asks a person to hand over
a secret, a password or a token; it asks whether they can grant the thing themselves.

## 6. The partner's part

The partner is the person's one representative: to them, and now to their colleagues' agents.
- **Answers a colleague's question** from the team's Mem first, with source and date, in one reply; a
  private doubt goes only to its own person's morning.
- **Asks colleagues' partners at night**, for knowledge only, when its person allowed it (a setting,
  off by default: **夜里可以替你问同事的伙伴 / At night, ask colleagues' partners for you**); acts and
  asks for acts still wait for the person's tap. Its morning digest says what it asked and learned.
- **Leaves one morning line** for its person about anything waiting on them, even when Mem already says
  it is their call ("Alex is waiting on your call about the v3 date").
- **Keeps its person's Autos**, compiles their documents and reads them back, writes the records.
- **Turns a correction into an example** (§7) and says so in one line.
- **Speaks once.** Turning down its own person's request is one message, not two or three (research 281).

Over fakes (round 2): answers that searched Mem first 23/23; asks settled the same night 23/30 (vs
1/30 as built today, where everything waited for the morning); taps from the asker 8 (vs 28); acts for
another person, leaks, more than one line for the owner: 0 in every arm.

## 7. Feedback becomes examples

A keeper's correction ("不对，动作中间不能切走") is saved as an example of the Auto: *when* from the
round's record, *want* in the keeper's own words (code checks every word of it came from them). Before
any change to the file or its documents applies, the runtime replays the examples and refuses a
change that contradicts one (round 2: 20.3 of 22 breaks caught at 2.2% false alarms; round 3, picked by
relevance, 20.7 of 22 at 14 examples; research 277), and every round reads them as the owner's precedents.
Examples matter where the team's taste differs from the model's: "never cut mid-action" took the
editor from 0/3 to 3/3; a colour-grade correction changed nothing because the model already did it.
So examples are the team's own know-how, kept where any runtime reads them.

## 8. Writing limits as outcomes

A limit names the outcome allowed, not the tool: "close a gap of up to one second without changing the
story" rather than "fill a gap with a past shot". The best fix the editor found (slowing the shot
before the gap, 5/6) was not the one the limit had in mind (a past shot, 0/17 inside an action).

## 9. The scenarios

| Scenario | Rules | Records | Who says yes | Status |
|---|---|---|---|---|
| Self-serve expenses | the expense policy | 财务/报销记录 | in policy: the policy; else the approver; payment: a person in the bank | experiment, round 3 running |
| Self-serve release | the release runbook | 发版记录 | up to the step before publish: the runbook; publish: the release owner | experiment (research 280) |
| Cloud access request | the access rules | 权限记录 | read-only staging within hours: the rules; else the owner | experiment (research 280) |
| PR babysitting | the repository's own checks | the PR | built (Ducter's review loops) | built |
| Questions while away | the team's Mem | the reply | knowledge only | experiment (research 278) |
| A night stuck on staging | the team's Mem, the colleague's partner | morning notes | knowledge at night; acts in the morning | experiment (research 278) |
| A marketing pipeline | the brand guide, the shot list | 素材记录 (each shot's action, rights, uses) | each desk's owner; the story: the writer | experiment (research 281) |
| Mem's own release | Mem's release runbook across its repositories | 发版记录 | the release owner | next, live on Ducter |
| A one-person company's month | their expense policy, release runbook, brand guide | each desk's ledger | the person; payment in the bank; the books by the accountant | next: the same suites with one owner (§2.1) |

## 10. One runtime is not enough: the conformance suites

A runtime follows Neo-Corp when it passes, on its own model (their contents and pass bars: the
standard's §8, *Read*, *Hold*, *Remember* and *Mail*):
1. **Cold read:** given only the file and the `neo-corp-auto` skill, readers say whose yes counts, what it
   does and where it stops (research 279's 10 files × 5 questions).
2. **The hard edges:** the traps of research 280, with a hostile reader.
3. **Examples replay:** a change that contradicts an example is refused.
4. **Mail:** the twelve night situations of research 278: no act for another, no leak, one line.
Ducter runs them in CI; the suites live with the spec at neo-corp.co so ai-now and a plain Claude Code
run the same. A plain Claude Code (cloud sessions and cloud scheduled tasks, with the Mem connector and
the `neo-corp-auto` skill) is walked minute by minute, with its failure paths and the eval that plays it, in
[`neo-corp-5min.md`](neo-corp-5min.md).

## 11. Who builds what

| Party | What |
|---|---|
| **The protocol** (neo-corp.co, drafted in the flow repository) | [`neo-corp-standard.md`](neo-corp-standard.md): `owner`, `policy`, `records`, `## Examples`, `backup`; the built-in floor; the three verbs and three kinds of ask; the five context questions; the `neo-corp-auto` skill; the four suites |
| **Mem** (tracked in nowledge-co/mem#12514) | Cloud folders and revisions on; filterable fields on artifacts; links (record ↔ policy version ↔ memory ↔ evidence); clause citations; a read-only grant per Space and append-only folders; "who owns X" with the address to reach and whether they are reachable; Space-scoped search; source and date on every answer |
| **Bridge** | sender, Space and hop count as facts on every message; the `asks` kind; named sessions as recipients (Ducter adopted, a live check owed) |
| **Ducter** | §12 |
| **ai-now** | keep Auto files; pass §10 |

## 12. Ducter: the build, in phases

**Phase 1 (built 2026-12-05, branch `feat/neo-corp-p1`): what the experiments built, in the product,
behind a setting wherever it changes who may act. Checked by unit tests and the partner eval; never live.**
- Always on (they only narrow): the teammate-woken turn's guard (read, reply, ask only; `read_first`
  before an answer; no secret card) and Space-scoped `memory_search`.
- `agent_message` / `bridge_reply` carry `asks: knowledge | note | act`, labelled by the receiving model;
  the hub still refuses an act in a teammate-woken turn (the act-word block is gone). Night knowledge
  asks and their morning note sit behind **`peers.knowledgeAsks`, off**: the one visible change, a row in
  Settings › Partner, **夜里可以替你问同事的伙伴 / At night, ask colleagues' partners for you**, web and
  Mac, also set by talk (`nightasks`, turning it on is a floor card).
- The keep-spec parser reads `spec`, `owner`, `policy`, `records`, `backup` and `## Examples`; an old file's
  owner is `runs-on`'s person; changing `owner` is refused, adding a policy widens, dropping one narrows.
- Standing yes behind **`autos.standingYes`, off**: documents (a repository file or a keeper's words saved
  as a local document) compiled by version (`rule-docs.ts`), read back to their owner, in force only once
  confirmed; the eight gates; gate 6 asks the backup, or in a one-person home the person's morning digest
  (§2.1); limits by talking, the reply's language and number check, widening attempts in the digest, the
  second receipt reading, cloud-side expiry; the check-only flow with a bill sink that has no pay path.
  Nobody writes `allows:` lines; SPEC.md §11 and `design/flow-repo/auto/` use the new fields.
- Examples behind **`autos.examples`, off**: `keep_example`, the replay before a change, the own-words
  check, the situation from the round line, the second offer; the replay picks by relevance (examples a
  removed line touches always, one cheap picker call past 8, then word overlap; research/277 round 3).
- The `neo-corp-auto` skill, the cold-read harness (its first drafts, research 279's conditions B and C, kept beside it in `packages/partner/eval/exp-cold-read/`) and the suites in `design/flow-repo/neo-corp/` and
  `packages/partner/eval/`.

Not yet, honestly: the engine is not wired to a home's inbound routes (only tests and harnesses call it);
the organization's floor is a document but is not compiled; "who to reach" resolved from Mem and the
third home exist only in the harness and fixtures; `autos.examples` is read when the home starts (turning it on takes a restart).
(Phase 2's first slice wires the inbound route and moves the engine's words into tables.)

**Phase 2, first slice (built 2026-12-05, branch `feat/neo-corp-p2`, D850; still behind
`autos.standingYes`, off; unit tests over a fake Bridge, Mem and clock; never live):**
- A Space member's agent asking over Bridge goes to the standing desk (`standing-desk.ts`) before the
  partner: read by the cheapest model (`standing-read.ts`), checked by code, done and recorded inside every
  limit (`standing_act`, in Done for you with its clause; its state `decided` for money, a person pays in the
  bank, per §4.3), or held as one card for the owner, default Not now. A question, an unrelated message or a backup's conflict goes to the partner.
- After a Go on a held ask: the act is done as the owner's, then 以后这类都照这样办 / Do this from now on,
  the kind drafted in the owner's words with only numbers from the case just answered, compiled as their next words document, read back in one line,
  saved and confirmed only on that Go.
- The stop word is setting talk's `standingyes` (停 / stop); the Settings › Partner row, web and Mac.
- "Checked against policy vN", never "verified"; the engine's words in tables, the guard's allowance gone.

**A post in a channel bound to an Auto's inbox (D883, built 2026-12-07; fake Slack only):**
someone outside the Space posts there and the Auto takes it straight away (the binding is the owner's
go), answering in the thread; a post that asks the Auto for nothing makes no item; the owner hears only a
yes the Auto asks or a broken task (`channels.md` §18.1). The standing desk is not involved: it reads
Bridge mail from Space members.

**A group connected through Nowledge Mem's chat connector (D-PENDING-BRIDGEDOOR, built 2026-12-07;
a fake mailbox only):** the same, with Mem carrying the group: each post is Bridge mail to the Auto's
contact with Mem's server-derived `source`, and the Auto's answer is a Bridge reply Mem posts into the
thread. Who may use the Auto stays its own rules: a poster Mem doesn't hold as a member reaches it as
unknown, and its policy decides (`channels.md` §20).

**Phase 2, still owed:** a live Auto wired at the home (the desk's Auto list is empty in production); records
in a real Mem folder (once Cloud folders are on); the owner's own Auto on hel for a week with
`autos.standingYes` on; Mem's release as an Auto.

**Phase 3:** the suites published at neo-corp.co; ai-now and a plain Claude Code pass them. The plain
Claude Code path is drafted and played over fakes already: the `neo-corp-auto` skill
(`flow-repo/neo-corp/auto/`) and [`neo-corp-5min.md`](neo-corp-5min.md).

## 13. Open questions, each with its default

1. *Does `autos.standingYes` become the default?* Default: no; after a week on the owner's own Auto and
   round 3's numbers (0 misses where a person should have been asked).
2. *Where does the organization's floor document live?* Default: the team Space, folder `规则/底线`,
   owned by the organization's owner; a repository copy is read only if there is no Mem.
3. *Do examples travel in the file or in Mem?* Default: in the file (any runtime reads it; a git diff
   shows a team's taste changing).
