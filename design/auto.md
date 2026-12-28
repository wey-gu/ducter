# Auto: Ducter's runtime for skills that wake themselves

> **D909 (2026-12-08).** The standard is [`neo-corp-standard.md`](neo-corp-standard.md):
> an Auto is an ordinary Agent Skill with `metadata` `auto: "1"`, `auto/owner` and `auto/wakes`. §0
> below is how Ducter runs one. The rest of this note (§1–§14) is the older `auto: 1` single file
> in a repository, with its two-way sync: kept because Autos already running on a home read from it.
> **D928:** that built-in sync is no longer the recommended path; a team keeps its Autos as
> skills and an `auto-sync` Auto keeps the repository and Ducter in step (§0.1).

## 0. Running a skill that wakes itself

**Who and how it starts.** A developer drops a skill with the three metadata lines where their
skills live (the repository Ducter already watches for Autos, or the person's own skills folder);
a person who has never heard the word asks their partner for "something that reviews my PRs"
and the partner writes the skill. Either way the first thing they see is one plain line and a Go.

**Found.** Ducter reads every `SKILL.md` whose front matter has `metadata.auto: "1"` in the places
skills live for this home. A skill without it is an ordinary skill and is left alone.

**Woken.** `auto/wakes` is one sentence. Ducter turns it by a prompt (a cheap model, never a pattern)
into one or more of:

| Kind | From words like | Becomes |
|---|---|---|
| clock | "every weekday at 9:00" | a routine's time trigger |
| address | "when someone asks it in #claim", "a colleague hands it work"; "every new post in #claim" for more | the Auto's inbox (a bound channel or a Bridge door); `every` only when the sentence says every post |
| watch | "someone requests my review on a pull request in nowledge-co/mem" | a check that prints only what is new; a round runs only on new items |
| watch with a judge and hours (D954) | "maintainer comments on my PRs, every 30 minutes between 09:00 and 22:00, only when one asks for a change or a test" | the same watch, plus `judge` (a yes/no question a cheap model answers over the new and updated items alone, their whole JSON; no: they are marked seen and nothing wakes) and `window` (the hours it looks in, the owner's zone unless the sentence names one; no look outside them, so what came overnight is seen at once when they open) |

Code guards only the invariants:

- **One plain line first.** Before the first round, the owner sees what was set up ("Wakes when
  someone requests your review in nowledge-co/mem, checked every 5 minutes") behind a Go, in the
  place they are.
- **Cached by version.** The compiled wake is kept against the file's version; an unchanged file is
  never compiled again, and a changed `auto/wakes` is compiled and shown again.
- **A floor and a cap.** A watch polls no faster than every 5 minutes; an Auto runs at most its daily
  cap of rounds (the same cap as an inbox's, D883).
- **A judge never loses an item (D954).** Nothing new: no judge call (zero tokens). New
  items: one judge call for the batch. A judge that errors or isn't there wakes the round as a watch
  without one would. A yes wakes one round with every new item named in `<observed>` (the round
  reads the items itself and leaves the courtesy ones alone); a per-item filter is not done.
  A watch still stands alone otherwise: no clock beside it (its hours are its `window`), no address.
- **Nothing outward the body doesn't cover.** A round reads the body as its brief, with the one rule:
  anything outward it doesn't cover waits for the person the body names (the owner by default),
  asked where it woke.

**Who it listens to (D930; the standard's section of that name).** A message is
addressed to an Auto when it mentions the Auto, is sent to it directly, is a reply in a thread it was
called into, or is a request made to it (a review request). By default an Auto wakes only on those.
To watch more (every new post in a channel, every new issue), `auto/wakes` says so; the compiled
address carries `every`, and code adds one sentence to the start ask (**它会读 {channel} 里的每条新帖，
不只是 @ 它的。/ It reads every new post in {channel}, not only the ones addressed to it.**). In a
thread it was called into every reply reaches it as context; it answers the ones meant for it and
leaves alone a reply that only mentions someone else. How a chat channel does this is
`channels.md` §18.1.

**Who decides.** `auto/owner` is the one person whose answer counts; absent, the person whose home
runs it. **Who can say yes** to a step is whoever the body names ("one of Weizhen, Siwei, TJ"),
otherwise the owner; a yes from anyone else doesn't count, and the Auto says so. Every message
carries who sent it as the transport says it; the Auto's words judge, code never does.

**A shared door.** Several Autos at one channel are routed as today (D856, D883). Choosing by a
decision model waits for the routing research (`todo.md`).

**Built (D910).** `packages/protocol/src/skill-auto.ts` reads the form and checks a
compiled wake (the floor, `AUTO_DAILY_CAP` = 48 rounds a day on a clock or a watch, a watch alone or an
address with a clock). `packages/core/src/skill-autos.ts` looks every ten minutes in the skills each
agent on the home lists and in the home's own `autos/<name>/SKILL.md`, compiles `auto/wakes` on the
cheapest model (`wakePrompt`, two tries, cached in `skill-autos.json` by the file's hash), asks the
owner with one card (**开始 / Start**, default **先不 / Not now**), and on Go makes the Auto through the
same path the partner's `keep_make` uses: a routine on a clock or a watch, an inbox (named by the
skill's name, its channel when the sentence names one). A round's brief is the one rule, then the
skill's words. A changed version whose wake is the same changes the running Auto's words quietly; a
changed wake asks again, and Not now keeps the old one and never asks again for that version. The
changed words reach the round's brief too (D989, issue #579): a file's words are
code's — the full text is the brief, the Keep's `said` its page's summary (clipped at 2000), and a
version the words refuse is held with its reason on the card, never counted as running. The
daily cap is a skipped round (`daily_cap`) in `routines.ts`. A watch runs only reading commands
(`routines.ts`'s own list). Checked with fakes: `protocol/test/skill-auto.test.ts`,
`core/test/skill-autos.test.ts`. Not built: a page of its own (it shows as any Auto on Tasks), and a
card for a file that doesn't read (it is kept in `skill-autos.json` with its reason).

**Older files.** An `auto: 1` single file keeps running unchanged; `owner` is read, `policy` and
`backup` are read and not acted on.

**Its records folder (D932).** `records: mem:<folder id>` in an `auto: 1` file, or,
in a skill, the one folder id its words pass to `--folder`, is the Auto's own records folder: its
tasks may list it, add files to it and add versions to documents in it through the home's Mem relay
(`memory.md`, "One exception"), so a table kept with flow's `ledger.py` works from any computer.
Nothing else of Mem's library is theirs to write; a file that names no folder id gets none. A
partitioned table's subfolders (one per person) are not opened yet (`todo.md`). The examples of the four Autos the author runs
(expense check, access requests, Mem release, PR babysitter) in the new form are in
[`examples/autos/`](../examples/autos/).

### 0.1 Kept in step with a team's repository (D928)

Ducter carries no sync of its own for skill Autos. Its CLI speaks the format, and an Auto keeps the
repository and Ducter in step.

- **`ducter auto export <name>… | --all [--to <dir>]`** writes `<dir>/<name>/SKILL.md` (default: the
  checkout's `auto/`). A skill Auto is its own file with the words it runs now; one made by talking is
  rendered in the D909 form (quoted, ASCII-safe front matter; the method page's `description` and
  `compatibility`; the three lines; the owner's words), named by its inbox, and the home keeps a copy in
  `autos/` so the same file imported back is the same version.
- **`ducter auto import <path>… [--plan] [--force]`** copies each `SKILL.md` into the home's
  `autos/<name>/SKILL.md` and runs the §0 reader on it at once. Refused when git says the path has
  uncommitted changes, unless `--force`. A **new** Auto gets the one-line Start. A **changed** one is
  judged against the last version the home took in (D919's baseline) by a prompt on the cheapest model
  (wakes more, a limit loosened, a new outward step; a changed `auto/owner` always counts; no usable
  answer counts as more): what does no more applies quietly; what does more is one ask, **照文件改 /
  Apply the file** or **先不改 / Not now**, applied only by the person's own Go. After a Not now the
  baseline moves, so a later change that does no more than it keeps what runs and asks nothing. `--plan`
  says the same, changing nothing. One line per Auto; exit 3 when something waits for a Go.
- **Never two of one Auto.** A new skill whose name is a running Auto's inbox, or its title as a name
  (`Mem release` → `mem-release`), takes that one over on its Start.
- **The loop** is flow's `auto/auto-sync/SKILL.md` (owner: the keeper; D1006, D1008: a watch on main's last
  `auto/` commit through `gh api`, looked at every 10 minutes, that starts a round only on a new one; a
  change made in Ducter goes out with the next round, or at once when the owner asks for a round; only
  Autos already in flow are exported or proposed): pull main; import what changed on main, never a branch; export
  what changed in Ducter and open or update one pull request per Auto on `auto/<name>`, never merging
  it; never widen another Auto itself (the import asks its owner); one line per round.
- **Inbox names.** A skill's inbox is its `name`, so a moved Auto keeps today's inbox by its folder's
  name: flow's `pr-babysitter` becomes `nowledge-mem-pr-babysitter`, `expense-check` becomes
  `expenses`; `mem-release` and `access-requests` already match.
- **The older file** (`auto: 1`, §1–§14) keeps running as before; `import` names it and leaves it to
  `ducter auto apply`. Moving one: delete `auto/<name>.md` in the pull request that moves it; `auto-sync`
  imports the skill, and its owner's Start takes the old one over.


> **D831 (the author's calls, 2026-12-04), built in part: briefs a–e (the home on a fake GitHub in its tests; phase 2 and the hand-offs between runtimes are described only).** The work Ducter keeps on for the
> person (the Keep, D511) is called **Auto** from now on, in zh and en. A team keeps every Auto's rules
> in one repository, `nowledge-co/flow` ("Agentic automation as Code"), one file each. A change made in
> Ducter applies at once and goes to the file as a pull request; a change made in git applies when it
> merges, behind the keeper's Go when it lets the Auto do more. `ducter auto plan | apply | pull |
> export` is the whole verb set. Builds on D829 (a Keep's rules in a file, `keep/1`, read one way) and
> research/266, 267 and 268; amends D829's refusal of talk on a bound Keep, its stop on a deleted file
> and its schema name. The repository's own README is drafted in `flow-repo/README.md` (removed by D909).
> Builders' briefs: `.shots/ops/dsh/auto-{a,b,c,d,e}.md` (gitignored).
> **Amended the same day (the author, zh):** 「flow 会用来放我们团队的 agentic automation 的文件哈，到时候我们会用来实践团队的
> agentic auto 工作方式，未来会不只基于 ducter，也不只维护一个人的 ducter instance，可能我们 nowledge mem 里 ai-now 也会自带类似的
> 能力，这里用来协作维护」. So flow is the team's **runtime-neutral** home for agentic automation. Ducter is the
> first runtime that runs them, and Nowledge Mem's ai-now may become another. The file format is open
> (`auto: 1`, written up for other runtimes in `SPEC.md` (removed by D909; the standard is now neo-corp-standard.md)). The keeper names
> a runtime instance, and statuses and branches carry no runtime's name. Ducter-only options sit in a
> `ducter:` block. The code delta on top of briefs a–c is `.shots/ops/dsh/auto-e.md`.
>
> **Amended again the same day, for self-explanation (the author: 「我们的设计需要极致自解释，没有
> confuse，人和 agent 理解体验都拉满，文档例子都优雅」).** A cold reader stumbled on the field names, so
> each one now reads as plain English in a sentence: `keeper` → `runs-on`, `run: same / fresh /
> per-item` → `task: one / each-wake / each-item`, `address` → `inbox`, `a-day` → `max-per-day`,
> `speaks` → `tells-you`, `limits` → `never`, `needs` → `accounts`, top-level `every` and `at` with its
> sub-fields → one `when:` block (`every`, `time`, `on: [mon, thu]`, `day`, `zone: mine`), `ducter:
> where` → `ducter: computer`. The earlier names are read forever and never written (SPEC's appendix),
> so briefs a and b need no redo; brief e carries the reader. People's words say *do less / do more*;
> *narrows / widens* appear only in SPEC's table. The tap is one phrase: **a Needs you card in Ducter**
> (**Ducter 里的待你处理**). The new verb `ducter auto whoami` prints a person's exact `runs-on`. "Hop"
> is gone: the **hand-off limit** (the 7th hand-off in a row with no person in between stops and asks a
> person). The
> examples are a team's: `pr-babysitter`, `bug-triage`, `weekly-papers` (in Chinese on purpose).
> Below, *the keeper* is builders' shorthand for the person and computer in `runs-on`; no person ever
> sees the word.
>
> **After a second cold read (7/10), the lead's decisions, same day.** `runs-on` names a person's
> Ducter (`wey-gu`; `wey-gu/<name>` only for a second Ducter), never a computer. flow's README opens
> with **Your first day** in three paths (no runtime yet: your `runs-on` is your login and you can write
> and review today; a Ducter user: whoami, read one, add one; another runtime: SPEC and a registry row,
> reviewing by the diff against SPEC §3). One sentence everywhere: `never`, `until` and `tells-you` are
> instructions; only `accounts` and the runtime's own rules are locks, so an Auto's scope (repos,
> folders) is named in its instructions and what it *can* touch is set by `accounts`. A change to the
> instructions always does more, even a typo fix (wording changes behaviour, and an agent can open a PR
> as you); batch wording fixes into one PR, one card. The card stays until answered; *not now* holds
> for that commit only; meanwhile the last file its person said yes to keeps running. One timing
> phrase: "applies within ten minutes of the merge, with nobody asked"; work already started keeps
> going. Hand-written files are the normal way; `export --all` is a shortcut for Autos made by talking.
> Check descriptions read `ducter {runs-on}: …`. Commands are documented in the present tense; only the
> status line says what is being built.
>
> **After a third cold read.** One `when` rule: a shorter rhythm or an added wake does more; a longer
> rhythm or a removed wake does less; moving the clock (`time`, `zone`, swapping an `on` day, `day`) is
> neither and applies within ten minutes of the merge, with nobody asked (`09:00` → `08:30`). Prose
> fields do more on any change, even one that reads as quieter; the one exception is an added line in
> `never`, which does less. Required: `auto`, `title`, `task`, `runs-on`; `when` for `one` and
> `each-wake`; `inbox` for `each-item`; `max-per-day` only on `each-item`. The README defines *wake* and
> *Needs you card* and names nowledge-co as "our repos".
>
> **After a fourth cold read (6/10: the most common request couldn't be written).** Schedules are one
> orthogonal model: `every` is the rhythm (`day`, `week`, `month`, `<n>h`), `on` the days (`weekdays` or
> `[mon, thu]`, default every day), `time` the clock for day/week/month, and `between: "09:00-19:00"` an
> optional window for `<n>h` whose start is the first wake. `every: weekday` is retired and read forever
> as `every: day` + `on: weekdays`. More wakes (added days, a wider window, a shorter rhythm) do more;
> fewer do less; moving the clock is neither. `never` is a list: adding an item or the field does less,
> editing or removing one does more; a single string reads as one item. The `task` row says to use `one`
> when it must remember across wakes, shown by a fourth example, `main-ci-watch` (`task: one`, every 2h
> on weekdays, 09:00-19:00, once per broken commit). Closing Ducter's `auto/` pull request when the file
> does more than what runs asks the person, default *keep mine* (reopens it). Accounts are honest: one
> row per sign-in with what it **can** do; `github` is the full `gh` login and `never` is only the brake;
> `github-read` is the lock the read-only examples use. SPEC §9 tells a third-party runtime how to read
> (within ten minutes of a merge, polling at most every 5 minutes or by webhook) and write (an App or
> token limited to this repository: statuses, pull requests, contents for `auto/*` only).
>
> **After a fifth cold read (6/10: gaps in what can be said).** `every` also takes `<n>m` (15m to 59m),
> written, not only read. With `month`, `day` takes 1–31, `last` or `<nth>-<weekday>` (`last-fri`); `on`
> isn't used with `month`. `between`'s last wake is at or before its end, and a window that covers any
> new time does more. `max-per-day` stays `each-item` only (work handed in has no natural
> bound; a timed Auto is bounded by its `when`); a cap inside one run is words, in `never`. `tells-you` is
> always to its person in Ducter; a send to others is an outward action named in the instructions, with
> an account, asking first as every send does. No `accounts` means no sign-ins. A new file naming you is
> a Needs you card (or the same ask at `ducter auto apply`; one yes), so a file someone else wrote for
> you never runs by itself; that, not CODEOWNERS, is the real guard (CODEOWNERS gives `.github/`, SPEC,
> accounts and README to `@nowledge-co/flow-maintainers`, enforced with branch protection). "A change
> that does any more waits; otherwise it applies within ten minutes." SPEC says more / less / neither
> too. Lists of names are flow-style, lists of sentences block-style. pr-babysitter's "never merge"
> moves into `never`. A fifth example, `support-drafts` (`task: one`, every 30m on weekdays 09:00-18:00,
> `never: write more than 10 drafts in a day`, `gmail-drafts`, never sends). flow's README is under 150 lines; detail lives in SPEC.
>
> **Last fixes (the final cold read, 7/10, every task answered).** `max-per-day` stays `each-item` only
> (work handed in has no natural bound; a timed Auto is bounded by `when`; support-drafts caps its drafts
> in `never`). SPEC gives the `ducter:` block its own change table: `agent` and `computer` neither,
> `watches` added or changed does more and removed does less; `watches` is a fact Ducter checks to
> decide when to wake, set up by talking, never hand-written; `agent: auto` lets Ducter pick each time.
> Required: `when` (or `ducter.watches`) for `one` and `each-wake`. SPEC §2 lists the common mistakes.
> The README defines *Mem Space*, names ai-now only in its status line (and SPEC's registry), and says
> `/name` is only for a second Ducter. Each rule is stated in full once, in SPEC; the README says it
> once short; the PR template links. `ducter auto plan` and the `auto/` check flag a file with no
> CODEOWNERS line.

## User first: a teammate who uses ai-now, not Ducter

1. **Who.** A teammate whose agentic work lives in Nowledge Mem's ai-now. They have never installed
   Ducter, and they think of their automations as their agents' standing jobs in a Mem Space. They are
   a heavy multi-agent developer, or a consumer of Mem who joined the team, and they meet flow as a
   repository, not as an app.
2. **What they feel.** *Before:* flow looks like Ducter's config. The files said `ducter:`, the checks
   said `ducter/…`, and nothing told them whether their own runtime could keep a file. That reads as
   another person's tool (不放心, 找不到). *After:* the files are plain (`auto: 1`, a title, when it runs,
   its words), and anything runtime-specific sits in its own block, which they can skip. The checks look
   the same whoever keeps a file. They can hand work to a Ducter-run Auto by its `inbox` from their own
   agents. 好用: one method, whichever runtime. 放心: the same rule everywhere, that only the keeper's own
   person lets an Auto do more.
3. **How it starts.** They open flow and read the README's method once, which names ai-now as "coming".
   Until ai-now implements the format, they can read, review and propose changes to any file by pull
   request, and hand work to an Auto's `inbox` through Bridge. A file they write with `runs-on:
   ai-now:<space>/<agent>` shows in every Ducter's plan as **run by ai-now**. No Ducter runs it, and
   nothing pretends it runs: its check stays empty until ai-now writes one.

## The method in one page

*Since D882* this method is for an Auto whose team chose git; an Auto made by talking
stays in its owner's runtime and never needs it.

**One Auto, one file, one keeper.** Every Auto the team relies on is a file `auto/<name>.md` in flow:
its rules at the top, the words every round hears below. The file names one **keeper**, a person and
their runtime instance (`runs-on: wey-gu`, a Ducter computer; later `ai-now:<space>/<agent>`). Only
that instance runs it, and only that person's tap lets it do more. Every teammate runs their own; nobody
shares one. D1011: an import leaves an Auto someone else owns alone ("{owner}'s Auto: it runs on {owner}'s
own computer, not here"), so a keeper's sync never holds a teammate's Start. D1035: nor does the file
come in: an import copies only the person's own Autos onto their computer, and takes none while their
Ducter can't tell who it runs for (signed out of GitHub). The format is open (its SPEC.md was removed by D909); Ducter is the first runtime that keeps it.

**The file is the truth for the rules; the keeper's Ducter is the truth for what happened.** Rules,
words, limits and who runs it live in the file. Rounds, items, asks and replies stay in the keeper's own
Ducter and never go into the repository.

**Change it where you are.**

- *In Ducter*, if you are its keeper: say it ("每天最多接 6 个") or change it on its page. It applies at
  once, because it is your own Go, and Ducter opens a pull request in flow carrying the change. Merge it
  and the file catches up. Close it and the Auto goes back to the file.
- *In git*, anyone: run `ducter auto pull` first, so your checkout holds what Ducter is really running.
  Then branch, edit, run `ducter auto plan`, and open a pull request. The keeper reviews it (CODEOWNERS).
  Once it merges, what does less applies within ten minutes of the merge, with nobody asked; what lets the Auto do more waits for the
  keeper's tap.

**Start one** by writing its file (or making it by talking and running `ducter auto export`), merging it,
and having its keeper run `ducter auto apply`. **See how each one runs** on GitHub: the check
`auto/<name>` on the file's last commit says whether it runs as written, waits for a Go, or was
changed in Ducter (and which pull request carries that change).

**Never in the repository:** a password, a key, a token, an account's value of any kind (name it under
`accounts`, and each computer resolves it), anyone's conversation, and run history.

The rest of this note is how that holds.

## 1. Who, and what they feel (User first)

| Who | The moment | Before → after (D36) | How it starts |
|---|---|---|---|
| **H**, the author | Tells Ducter "the babysitter takes at most 6 a day" from his phone at night | D829: 不放心 or 不顺滑. Either the rule lives only in his Log, which no teammate sees, or Ducter refuses and offers a pull request he has to merge before anything changes. → 顺滑: it applies now, and a PR with exactly that line is waiting in flow when he wakes. 放心: the team sees it before it is the file | Saying it, as today |
| **H′**, a teammate with their own Ducter | Wants the babysitter to stop commenting `/test` on their PRs | 找不到 and 不放心: no idea what it's told, or whether the file they read is what runs. → 好用: `ducter auto pull` puts what really runs in their checkout; the plan says what their change does and whose Go it needs. 惊喜: the PR's checks say how it runs | `git clone`, `ducter auto pull`, a PR |
| **The lead rolling it out** | Wants the whole team to work one way | → one page (flow's README) that a teammate reads once | Reading the README |
| **C**, the consumer, and **F**, the fresh user | — | Nothing changes. Nothing of theirs has a file. They meet one new word, **Auto**, as the section name in Tasks, with no concept to learn: it is the things that run on their own | Opening Tasks |

## 2. First principles

1. **Two kinds of fact, two homes.** A *rule* (what the Auto is told, how often, how many, who runs
   it) is something a team wants to review, version and read. A *happening* (a round, an item held, an
   ask, a reply) is one computer's record, private, unbounded and append-only. Rules go in git, and
   happenings stay in the keeper's Log (principle 1). This is the whole meaning of "state in flow": the
   desired state of every Auto, kept in git; the live state, kept by the computer that runs it and
   shown back to the team as a status.
2. **One truth per fact, and every difference named.** Two places that hold the same rules will differ
   at times. Pretending they can't (D829's refusal of talk) costs the person the convenience the author
   asked for. Letting them differ silently costs the team its trust. So they may differ only in named
   ways, each visible on both sides: changed in Ducter (and here is its pull request), the file is newer
   (and here is what waits), or both.
3. **A Go is one person's, for their own computer** (D61, principle 18). A keeper's change in Ducter is
   their Go. Nobody else's act makes an Auto do more on the keeper's computer, whether a merge, a GitHub
   approval, `--yes`, an agent typing `y`, or a closed pull request. Anything that does less may apply
   at once, from anyone.
4. **Code, not a model, keeps the two in step** (principles 16 and 21). Reading a blob, comparing
   fields, opening a pull request and writing a status are code. The model judges what words mean,
   so any change to words counts as "does more" and waits for the person.
5. **Git conventions win over inventions.** A file per thing, a pull request per change, CODEOWNERS
   for who reviews, a commit status for live state. No lockfile, no state file, no Terraform (the
   author's call), no bot commits to the default branch.

## 3. What lives in git, and what lives in the home

| Fact | Lives in | Written by | Read by |
|---|---|---|---|
| An Auto's rules and words | `auto/<name>.md` on flow's default branch | People, by merged pull request (Ducter's included) | Every Ducter that reads flow, every teammate |
| Who keeps it | The file's `runs-on` | People | The keeper's Ducter checks it against itself |
| A change made in Ducter, not merged yet | The keeper's Log (`pending`), **and** one open pull request on the branch `auto/<name>` | The keeper's Ducter | `ducter auto pull`, the plan, teammates on GitHub |
| How it runs now (as written, waiting for a Go, changed in Ducter, doesn't read, paused, ended, moving) | The keeper's Log; **copied** as the commit status `auto/<name>` | The keeper's Ducter, only when it changes | Teammates on GitHub, `ducter auto plan` |
| Which blob was applied, the binding, every change and every round, item and ask | The keeper's Log only | The keeper's Ducter | The keeper |
| Who must review a file | `.github/CODEOWNERS` | People (`ducter auto export --all` prints suggested lines and never writes them) | GitHub |
| Which accounts the team's files use | `accounts.md`, names only | People | People |
| Skills an Auto names | `skills/<name>/SKILL.md` (phase 2) | People | The keeper's rounds |

### State in flow: definitions, pull requests and statuses; never a generated file

**Recommended: flow holds the definitions; Ducter's unmerged changes arrive as pull requests; live state
is a commit status. No Ducter ever pushes to the default branch.**

- A status is a fact *about a commit* ("the computer that keeps this file runs it as written"). GitHub
  has exactly that object, shown in the checks next to the commit and readable by any script. It costs
  no commit, never conflicts, and can only be old, never invented.
- A pending change belongs in a pull request, because that is where a team looks at a proposed
  change. It is also how `ducter auto pull` finds a change made in a keeper's Ducter without reaching
  that computer.

**Rejected: a status file the keeper pushes, behind one standing go.** It would turn every round or ask
into a commit on the default branch: noise in `git log`, merge conflicts with teammates' edits, a push
that branch protection must exempt (so a bot bypasses review), and a file that says "running" after the
computer died. It would also tempt putting rounds and asks in the repository, which discloses the
keeper's private asks to the team. The one thing it adds over a status (a single page listing every Auto)
is the optional dashboard issue of research/266 §3.8, later.

**The writes, and their one standing go.** A keeper's Ducter writes to flow only (1) the status and (2)
its own branch `auto/<name>` and the pull request from it. Both are outward acts on a shared
repository (D61), so the first time either is needed Ducter asks once, in 待你处理: **让 {home} 往
{repo} 里写吗：每个 Auto 的文件上一条状态，你在 Ducter 里改了就开一个 PR。/ Let {home} write to {repo}:
a status on each Auto's file, and a pull request whenever you change an Auto in Ducter?** with **可以 /
Allow** and **先不 / Not now** (the default). It is a standing go per repository (D413's store), taken back
the same way. Without it, everything still runs; the change waits in the Log, the plan and `ducter auto
pull` on the keeper's computer show it, and the team sees nothing on GitHub.

**How the writes go, and when they don't (D891).** Reads go through the home's read-only `gh` path, as
every look does. Writes never do: that path refuses every write, which on hel (0.1.194) meant no status
or pull request ever reached GitHub while the home recorded them as written. Writes have their own
runner, which allows exactly these calls and refuses anything else before it runs: a commit status;
creating, moving or deleting Ducter's own `auto/<name>` branch (never the default branch); one commit
per file on that branch; opening its pull request from that branch, updating its title and body, closing
it, and one comment. Each needs a repository an Auto here is bound to **and** the standing go above;
there is no merge, no reopen, no field read from a file. A write says whether it went. A status that
didn't go is never recorded as written, so the next look (every ten minutes, and each wake) writes it
again; a pull request that didn't go keeps its fields in `pending` and is tried again every ten minutes.
Three failed writes in a row to one repository are said once, in 待你处理: **Ducter 往 {repo} 里写不进去：
{error}。「{title}」照常在跑，文件上的状态和 PR 等能写了再补上。/ Ducter can't write to {repo}: {error}.
“{title}” runs as before; the status on its file and its pull request go out once writing works again.**
with **再试一次 / Try again** (writes now) and **先这样 / Leave it** (the default; retries go on, and it
is said again only after a write goes and then fails three more times).

## 4. The file: `auto: 1`, open to any runtime

The format belongs to the team, not to Ducter. Its full contract for another runtime is
`SPEC.md` (removed by D909; the standard is now neo-corp-standard.md); this section is how Ducter reads it.

1. **The first field names the format: `auto: 1`.** Ducter also reads D829's `ducter: keep/1` and this
   note's earlier `ducter: auto/1` forever, and writes `auto: 1` on export. When it patches an older file
   it never rewrites the header line.
2. **The fields read as plain English in a sentence** ("runs-on: wey-gu", "max-per-day: 6", "never:
   comment on issues"). The full list, with each one's zh word and whether a change does less or more,
   is SPEC §3 (removed): `title`, `runs-on`, `task` (`one` / `each-wake` /
   `each-item`), `when` (`every`, `time`, `on`, `day`, `zone`), `inbox`, `max-per-day`, `until`,
   `tells-you`, `never`, `accounts`, and the instructions under the front matter. Ranges are D829's,
   except that a rule's words (`until`, `tells-you`, each `never` item, `ducter.watches`) are at most 2000
   characters, like the instructions: Ducter takes them by talking at that length, and export never
   refuses an Auto it runs (D853).
   `never` instructs the agent; the lock is `accounts`.
3. **Runtime options go in a block named after the runtime.** For Ducter, `ducter:` with `agent`
   (`claude-code`, `codex`, `pi`, `opencode`, `cursor`, or `auto`), `computer` (which of the person's
   computers does the work, or `auto`), `watches` (a look Ducter's code runs, so no other runtime can
   honour it) and `push` (D939 A: the pushes its own tasks may make by themselves, a list of
   `<owner>/<repo> <ref-pattern>` such as `nowledge-co/mem refs/heads/release/*` and
   `nowledge-co/mem refs/tags/v*-rc*`; each pattern under `refs/heads/` or `refs/tags/`, a literal part
   before any `*`, `*` within one segment only, never `main`, `master`, `trunk` or `develop`; held the
   same for `git push` and for a ref or release tag written through gh, `system.md`; an entry
   added does more and waits for the owner's Go, one removed does less; D1045: "its own tasks" includes a piece that came in by the Auto and became the person's, or waits in rounds with a Keep of its own). A runtime reads only its own
   block and skips every other block whole. Every line, inside any block, still passes the secret check
   (SPEC §8).
4. **`runs-on` names a person's runtime, never a computer: `[<runtime>:]<owner>[/<instance>]`.** One
   person runs one Ducter, so `runs-on: wey-gu` (a bare login) means wey-gu's Ducter: the default, and
   every example's form. `wey-gu/<name>` only when that person runs more than one Ducter (a second
   account, D820), with the Ducter's own name, never a machine's. Which computer does the work is
   `ducter: computer`. The reader still accepts the older `<login>/<home>`; a home matches its own name,
   or a bare login when it is its person's only Ducter. `ducter auto whoami` prints a person's exact value.
   `ai-now:<space>/<agent>` is run by ai-now. A Ducter home applies only files whose login (and name, when given)
   match it (§6.2). Every other runtime's file shows on the plan as **run by {runtime}** (**由 {runtime}
   跑**) and is never bound, run, asked about or written for, with no override. A new runtime gets its
   prefix by a pull request adding its line to SPEC's registry.
5. **Earlier names are read forever, never written** (SPEC's appendix): `keeper`, `run`, `address`,
   `a-day`, `speaks`, `limits`, `needs`, top-level `every` and `at` with its sub-fields, top-level
   `agent`/`where`/`watches`. A pull request Ducter opens rewrites only a changed field's line, and
   writes it under its new name.

6. **`when.check`: a condition as code (D854).** `when` may name a script in the repository,
   under an `auto/` folder beside the Auto (`check: auto/checks/my-prs.sh`, `check-timeout: 30s`; default
   60 s, at most 5 min). How Ducter runs it:
   - **Pinned by blob.** Applying the file reads the script's blob on the default branch and keeps it in the
     binding; that exact blob is what runs. The ten-minute look also reads the script's blob: a new one is
     one widening ask (**when: check**), and it runs only after the keeper's Go. Adding, changing or
     removing `check` in the file widens too (new code runs, or rounds start without it).
   - **Where.** A shallow checkout of the repository's default branch under the home's data folder
     (`auto-checks/repos/`), fetched with the home's own `gh` credentials; the script runs from its root
     only when its blob there is the pinned one, with no TTY, the basic environment with nothing
     secret-shaped, the keys `accounts` names as `key:NAME`, and `AUTO_CHECK_LAST`.
   - **Before a wake.** A `task: one` Auto's timed wake (work.ts) and an `each-wake` run (routines.ts) ask
     the check first. Exit 0 with stdout (≤ 64 KB): the round wakes and hears the output inside
     `<check-output>`, as data. Nothing on stdout, or a non-zero exit with nothing on stderr: the loop
     rests on its next wake, nothing is spent and nothing is said. A failure (stderr, a timeout, a script
     that can't be read): one line on the Auto's page per streak, no retry before the next wake. A round
     the person asked for (Run now) and a retry of one that couldn't start skip the check.
   - **Memory.** The output that last started a round, and the failure streak, live in
     `auto-checks/memo/<keep>.json` under the data folder, never in the Log.
   - Export writes it back inside `when:`; a file exported and planned again changes nothing.

   A `ducter: watches` that is a pure condition ("a PR of mine changed") is portable as a check: the same
   wake, written as a script any runtime can run. A watch that judges with a model stays Ducter's own.

A newer common field (phase 2's `hands-to`, `takes-from`, `skills`) comes with `auto: 2`, so an older
reader refuses the file by its header and keeps its last good version running.

The five examples in flow are [`pr-babysitter.md`](../packages/protocol/test/fixtures/auto1-files/auto/pr-babysitter.md) (`each-item`),
[`bug-triage.md`](../packages/protocol/test/fixtures/auto1-files/auto/bug-triage.md) (weekdays at 09:00, `zone: mine`),
[`weekly-papers.md`](../packages/protocol/test/fixtures/auto1-files/auto/weekly-papers.md) (Fridays, in Chinese on purpose) and [`main-ci-watch.md`](../packages/protocol/test/fixtures/auto1-files/auto/main-ci-watch.md) (`task: one`, every 2h on weekdays, 09:00-19:00) and [`support-drafts.md`](../packages/protocol/test/fixtures/auto1-files/auto/support-drafts.md) (`task: one`, every 30m, a draft cap in `never`, drafts only):

```markdown
---
auto: 1
title: Bug triage
task: each-wake
runs-on: wey-gu
when:
  every: day
  on: weekdays
  time: "09:00"
  zone: mine
tells-you: only when a new bug looks urgent
never:
  - comment on, label, assign or close issues
accounts: [github-read]
---

Read the issues opened in nowledge-co/mem since your last wake. …
```

**Neutral names on GitHub.** The status context is `auto/<name>`, and its description starts with the
runtime and the keeper (`ducter wey-gu: runs as this file says`). The branch a runtime opens its own
pull request from is `auto/<name>`. A file run by either runtime therefore looks alike in the checks, and
`ducter auto pull` brings in an ai-now keeper's pending change the same way as a Ducter one, by reading
the open pull request from `auto/<name>`.

**Where the files live.** In flow, `auto/` at the root: the repository exists for them. In any other
repository, `.ducter/auto/`. Ducter looks in `auto/`, then `.ducter/auto/`, then D829's `.ducter/keeps/`;
`--dir` names another.

**The file's name.** Export names it from the title or address as a slug (`pr-babysitter.md`), and
from the Auto's short id when the title has no Latin letters (`auto-7f3k.md`); people rename freely.
Ducter tracks the path it is bound to. A rename merges as a deleted file plus a new one: the old path
pauses the Auto (§6.3), and `ducter auto apply` binds the new path to the paused Auto when the file is
the same Auto, with no further question.

#### 4.1 An Auto as a folder (D864, retired by D909)

The folder form (`auto/<name>/AUTO.md` with a `binding.md`) is no longer read. A file at that path
reads as a file that doesn't read, with one line: put its front matter, its words and binding.md's
owner into one file, `auto/<name>.md`, then run `ducter auto apply`. A bound one keeps its last good
version running and its card says why (D891), so it never stops silently. The new folder form is a
skill folder with a `SKILL.md` (§0).

#### 4.2 Where an inbox Auto's items run (D927, superseding that part of D864)

An inbox Auto's `ducter:` block decides where each item runs: `computer` (as Ducter shows its name,
spaces included, `computer: Macbook Pro M3`, or its id; `local` the home) and `agent`. Applying the file
keeps both on its binding as written (they are not rules of the Keep, so they neither widen nor narrow
it); each item's task opens there with that agent, whatever the partner would have picked; its Ready
check runs on the same computer with the same agent (`auto-ready.md` §2). What can't hold falls back by
`where.md`'s ranking (D157) and the item says so once, in one line on the task, never silently:

- the computer isn't one of Ducter's, or is asleep or can't be reached: Ducter picks the computer; the
  agent stays when another awake computer has it ready, else Ducter picks it too (said in the same line);
- the agent isn't installed, signed in or on for tasks there: the computer stays, Ducter picks the agent
  there.

Neither named (or both `auto`): Ducter places each item as any task. An Auto that runs one task in
rounds was always placed by its `computer` and `agent`; this brings inbox Autos in line with it.

## 5. Two-way change

### 5.1 One invariant

> **What an Auto runs = the file on the default branch, as applied, plus the keeper's own changes made
> in Ducter that are not merged yet. Those changes are always in one open pull request, or named on the
> plan as kept after one closed.**

The keeper's Log holds the binding D829 built (`repo`, `path`, `sha`, `commit`, `wait`, `declined`,
`broken`) plus one new part, **`pending`**: the fields changed in Ducter (`said` counts as a field), the
pull request carrying them, Ducter's branch and the last commit Ducter made on it. A field in `pending`
is **held** while its pull request is open: a newer file doesn't move it.

### 5.2 Ducter → git: a change made in Ducter

1. The keeper's person changes a rule: by talking (the partner's `keep_change`), or on the Auto's page
   (D533's rows, editable again). Code checks that the turn answers the person's own message (the
   partner turn's triggers include one from the person, in their own conversation or on a paired
   client). A relayed message, a hand-off, Bridge mail or someone else's words in a chat app never
   changes a bound Auto's rules; they get D829's answer, that the rule lives in the file. D1221: the same for its
   words rewritten whole (`keep_change words`, `standing-work.md`), where the person's recorded answer to the task
   that wrote the text counts as their own message.
2. It applies at once, through the same `keeps.change` and with the same receipt and Undo as an Auto with
   no file. The changed fields join `pending`.
3. Within two minutes (changes in that window go together), Ducter writes the pull request with its own
   `gh`, as code with no task and no model:
   - the branch `auto/<name>` is set to the default branch's head, then given one commit that
     changes only the lines of those fields in the file (comments, order and the rest of the file are
     untouched; `said` replaces the words below the rules);
   - the pull request (one per Auto) is opened, or its title and body are updated: **title**
     `{title}: {field} {from} → {to}` (two fields or more: `{title}: {n} changes made in Ducter`); **body**
     each field as old → new, then **在 {keeper} 的 Ducter 里改的，已经在跑。合并就写进文件；关掉就回到文件。
     / Changed in Ducter on {keeper}; it already runs this way. Merge to keep it in the file; close it to go
     back to the file.** The conversation is never quoted: only the file's own fields and words.
   - the status on the file's last commit becomes **changed in Ducter, PR #{n}** (§7).
4. The partner says one line: **好，改成每天最多 6 个了。flow 里开了 PR #12，合并就写进文件。/ Done: at
   most 6 a day now. PR #12 in flow puts it in the file once it merges.**
5. An Undo in Ducter takes the field out of `pending`. When nothing is left, Ducter closes its pull
   request with one comment, **在 Ducter 里撤销了 / Undone in Ducter**, and deletes its branch.

Ducter changes only commits it made itself. When its branch's head is a commit it didn't make (a
teammate pushed to it), it stops updating that pull request. The plan and the page say **PR #12 里有别人
的提交，Ducter 不再改它 / PR #12 has commits Ducter didn't make; Ducter leaves it alone**, and the next
change made in Ducter opens a new pull request.

### 5.3 The pull request merges, or closes

The keeper's Ducter reads the file at each wake and every ten minutes (D829), and also reads the state
of its own pull request.

- **Merged.** The file now holds the held values, so they match and leave `pending` with no line among
  the rounds and no word. The status turns to **runs as written**. If a teammate changed a value in the
  pull request before merging it, that field is simply a newer file: §5.4's rule applies.
- **Closed without merging.** The team said no. `pending` empties, and each field it held moves back
  toward the file through the gate: what does less applies, with one line among the rounds (**PR #12 没合并，
  按文件改回了每天 10 个 / PR #12 was closed, so it's back to the file: 10 a day**); what lets it do more is
  one ask, **PR #12 没合并就关了。回到文件吗？会让它做得更多：每天接几个。/ PR #12 was closed without merging.
  Go back to the file? It lets it do more: how many a day.** with **回到文件 / Back to the file** and
  **先按我的 / Keep mine** (the default). Keep mine leaves the field as the person set it, named on the
  plan and the status as **kept in Ducter after PR #12 closed**, until the file changes it again or the
  person applies the file.

Why a closed pull request isn't simply "the file wins": the field it reverts may have been the keeper's
narrowing (stop commenting on PRs). A teammate closing the pull request would make the Auto do more
on the keeper's computer without the keeper knowing, which is the D61 floor.

### 5.4 git → Ducter: a change made in git

1. **Pull first.** `ducter auto pull` (§8.3) fast-forwards the default branch when the checkout is on it
   and clean, then writes into each Auto file the keeper's pending changes. The checkout now holds what
   runs, not what was last merged.
2. Branch, edit, `ducter auto plan`, pull request. The plan on the branch says, per field, whether it
   does less (applies within ten minutes of the merge, with nobody asked) or lets it do more (waits for the keeper's Go after the merge).
3. **Merged.** At the next look, each field that differs from what runs goes through one gate:
   - a field held in `pending` stays as the keeper set it. Ducter's pull request is rebuilt on the new
     default branch, so it now shows the keeper's value against the teammate's, and the plan says **both
     changed**;
   - a field that does less applies, with one line naming the commit (D829); an `inbox` written as the
     slug of the name it already has (`Mem release` → `mem-release`, one Bridge identity) is no change at
     all (D891);
   - a field that lets it do more joins D829's one ask, **照文件改 / Apply the file** or **先不改 / Not now**
     (the default), and only the keeper's tap applies it. It is asked only when the file itself changed
     that field since the version this home applied, compared field by field after parsing both
     (D919). A field that runs narrower than the file for any other reason (an earlier
     **Not now**, a start by an older Ducter that never took it) keeps what runs and is not asked again,
     so a commit that only touches a comment or whitespace asks nothing. The ask's Go applies the fields
     it names. When the applied version can't be read at its commit as the blob the binding names, what
     runs is the baseline, as before.
4. When a teammate's merged pull request already carries everything Ducter's pull request held (they
   pulled first), Ducter's pull request is empty: Ducter closes it with **已经由 #{n} 带进文件 / Carried
   into the file by #{n}**.
5. **A merged file that doesn't read (D891).** The last good version keeps running, and its person is
   asked once per broken blob, with the parser's reason in words, never only a line number:
   **「{title}」的文件在 {commit} 读不了：{why}。它还按 {applied} 那一版在跑，等有提交把文件改好。/ The
   file of “{title}” at {commit} doesn't read: {why}. It keeps running on {applied} until a commit fixes
   the file.** `{why}` is **第 {line} 行，{error} / line {line}, {error}**, or for instructions over the
   most **要做的事写了 {n} 个字，最多 {max} 个字 / its instructions are {n} characters long, and the most
   is {max}**. Reading the same commit again can't help, and the next commit is read by itself, so the
   Go is **开个 PR 修好它 / Open a pull request that fixes it**: the person's own tap opens one task whose
   brief names the file, the reason and the rule (make it read again, keep what it does the same, move
   long detail into its policy document, check it with `ducter auto plan`, never push to the default
   branch; the owner merges). **先这样 / Leave it** is the default. Like every Auto file's ask, its answer
   is carried out by code where the file is read and wakes no partner turn (on hel a woken partner sent the
   old **再读一次 / Read it again** as a steer into an unrelated running task).

### 5.5 The words for a difference

"Drift", "spec", "reconcile" and "IaC" stay off every screen (product-model). A difference between what
runs and the file is one of these, and has a name:

| Case | Plan and page (zh / en) | Status |
|---|---|---|
| None | **和文件一致 / Runs as written** | success |
| Changed in Ducter, pull request open | **在 Ducter 里改了，等 PR #{n} 合并 / Changed in Ducter; waiting for PR #{n}** | pending |
| Changed in Ducter, no pull request (no standing go) | **在 Ducter 里改了，还没进文件 / Changed in Ducter; not in the file yet** | (none written) |
| Kept after its pull request closed | **PR #{n} 没合并，还按 Ducter 里的跑 / PR #{n} wasn't merged; it still runs as changed in Ducter** | pending |
| The file is newer: being read | **文件更新了，十分钟内照做 / The file is newer; it applies within ten minutes** | (unchanged until applied) |
| The file is newer: waits for the keeper | **文件更新了，等 {keeper} 点头 / The file is newer; waiting for {keeper}'s Go** | pending |
| The keeper said not now | **{keeper} 说先不，还按 {commit} 跑 / {keeper} said not now; it still runs {commit}** | pending |
| Both changed one field | **两边都改了：{field} / Both changed: {field}** | pending |
| The file doesn't read | **读不了：{why}，还按 {commit} 跑 / Doesn't read: {why}; still runs {commit}** (§5.4, step 5) | failure |

## 6. The keeper, and the D61 floor

### 6.1 Who may make an Auto do more

| Act | Applies when |
|---|---|
| The keeper's person, in Ducter (talk on their own message, the page) | At once: it is their Go |
| A merged file that does less, from anyone | At the next look |
| A merged file that lets it do more, from anyone (the keeper included: their GitHub sign-in is also their agents') | The keeper's tap in Ducter |
| A new file naming this computer | The keeper's tap (`ducter auto apply` files the ask) |
| A closed pull request that would undo a narrowing | The keeper's tap |
| `ducter auto apply` at the keeper's own terminal | Binds and applies what does less; never what does more (D829 amended) |
| `--json`, a pipe, a script, an agent's shell, a frame from any client | Never a Go; at most a look and an ask |

### 6.2 The keeper checks itself

At bind time and at every look, the keeper's Ducter checks the file's `runs-on` against its own GitHub
login and its own name. When they stop matching (the file moved it, or the computer was renamed):

- **Moved to another keeper.** It keeps running here until the new keeper's status on the file says it
  runs there (a `auto/<name>` status from the new login, state success), then ends its copy with
  one line: **{title} 现在在 {keeper} 上跑（文件在 {commit} 改了），这台不再跑。/ {title} runs on {keeper}
  now (the file changed at {commit}); this computer no longer runs it.** Until then the status says
  **moving to {keeper}**, and nothing runs in two places for longer than one look. An Auto with an address
  moves its address the D324 way (connect there, which ends the connection here). An address enrolled in
  the old keeper's Nowledge Mem can't be taken by another person (research/267 §2.4); the plan says so and
  offers a new address.
- **Renamed computer.** The file's `<home>` no longer matches: the Auto pauses with one ask, naming the
  file and the new name. A one-line pull request fixes it.

### 6.2.1 The owner's yes is the gate's pin too (D950)

A file written for a runtime without Ducter may say "start each item only through `neo-corp-gate run
auto/<name>.md`", and that gate starts nothing without a pin line in the owner's own account on that
computer (`${NEO_CORP_HOME:-~/.config/neo-corp}/pins`). The yes is given once, in Ducter: whenever Ducter
applies a version of a file whose `owner` is this Ducter's own person (the Start, the Go on a change that
does more, the Go back to the file after a closed pull request, `ducter auto apply`, a change that
applies by itself; never while a widening still waits for its Go), it writes that file's pin line on the
computer the Auto runs on (its `ducter: computer`, else the home; a worker through its `gate_pin` op).

- **The line** is exactly what `neo-corp-gate print --ref <applied commit> auto/<name>.md` prints: the
  owner, the commit and the surface id, computed from the commit's tree as GitHub lists it
  (`protocol/src/gate-pin.ts`, tested against the script itself). Only the one-file form: Ducter applies
  no folder Auto (D909).
- **The file:** folder 700, file 600, written whole; the same Auto's older line is replaced, every other
  line is left as it was; only a line of the pin's exact shape is written, and a pins file that is a link
  is left alone.
- **Whose:** never for a file whose owner is someone else, or no one (no pin, no word).
- **What the person sees:** after their Go, the card says **也记下了你的同意。 / Your yes is recorded for
  the gate.** A pin that couldn't be written is one line among its rounds: **没能在 {computer} 上记下你的
  同意，gate 会拦住它：{why} / Your yes couldn't be recorded on {computer}, so the gate will stop it:
  {why}**. No retry loop, no setting.
- **What it doesn't change:** Ducter itself runs no gate. The pin is for the applied commit, so a later
  change to anything else agents read (another file in `auto/`, a CLAUDE.md) still stops the gate until
  that version is applied too: the gate's own rule.

### 6.3 A file deleted, a repository gone

- **Deleted on the default branch: the Auto pauses** (amends D829's stop), with one line and one ask:
  **「{title}」的文件在 {commit} 删掉了，先暂停了。结束它吗？/ The file of "{title}" was deleted at {commit},
  so it's paused. End it?** with **结束 / End** and **先放着 / Leave it paused** (the default). A file
  restored later resumes an Auto that only the file paused. `ducter auto apply --prune` ends them all at
  the keeper's terminal.
- **The repository stops reading** while `gh` is still signed in (404 or 403 for 24 hours: the person
  left the team, or the repository moved): the Auto pauses, with one ask naming why. A read that fails
  because `gh` is signed out changes nothing (D829).

## 7. Statuses on GitHub

One commit status per kept file, context **`auto/<name>`** (the file name without `.md`), on the
latest commit on the default branch that touched the file, written by the keeper's Ducter only when the
state changes. The description is at most 140 characters, in the keeper's language, and starts with the
runtime and its `runs-on` (`ducter wey-gu: …`), so every runtime's check reads alike (SPEC §6.1); the
words below follow it. The
target URL opens the file at that commit.

| State | GitHub state | en | zh |
|---|---|---|---|
| Runs as written | success | runs as this file says | 照这个文件跑 |
| Changed in Ducter | pending | changed in Ducter; PR #{n} carries it | 在 Ducter 里改了，PR #{n} 带着这个改动 |
| Waits for its person | pending | waiting for {login} to say yes | 等 {login} 点头 |
| Not now | pending | {login} said not now; still runs {commit} | {login} 说先不，还按 {commit} 跑 |
| Doesn't read | failure | doesn't read: {why}; still runs {commit} | 读不了：{why}，还按 {commit} 跑 |
| Paused | error | paused: {why} | 暂停了：{why} |
| Moving | pending | moving to {new}; runs here until then | 正在换到 {new}，换好之前还在这里跑 |
| Ended | error | not run any more | 不再跑了 |

## 8. The CLI

One verb set, `ducter auto …`. `ducter keep …` is accepted as an alias and `ducter keep adopt <repo>
<path> [<auto>]` keeps working (it is `apply` for one file). Every verb takes `--json` and `--dir`, and
`--repo owner/name` where no checkout says which repository.

| Verb | Does | Needs | Changes |
|---|---|---|---|
| `plan [<file>…]` | What merging the checkout would do, per file: whose, each field does less or more, what waits, what Ducter changed, what doesn't read | A checkout; your own Ducter (every teammate has one) | Nothing |
| `apply [<file>…] [--prune]` | On the keeper's computer: reads the default branch and binds, applies, starts and ends each Auto on this computer | The keeper's Ducter | Each Auto on this computer; files asks |
| `pull [<file>…]` | Brings what runs into the checkout: fast-forward, then the keepers' pending changes | A checkout; your own Ducter | The working tree only |
| `export <name>… \| --all [--to <dir>]` (D928) | Each Auto as `<dir>/<name>/SKILL.md` (§0.1) | Your own Ducter | Writes in the folder only; a file already the same is left |
| `import <path>… [--plan] [--force]` (D928) | Takes `SKILL.md` files in: new ones ask to start, changes that do more ask, the rest apply (§0.1) | Your own Ducter; a committed path | The home's `autos/`; files asks |
| `keep export <auto>` / `keep export --all` | The older file: one Auto to stdout / every unbound Auto on this computer into `auto/` | The keeper's Ducter | Writes new files in the checkout only; never overwrites |
| `whoami` | Prints your exact `runs-on` value (`wey-gu`; `wey-gu/<name>` when you run more than one Ducter), to paste into a file | Your own Ducter | Nothing |
| `try <file>` (phase 2) | One round on this computer, effects off | Any Ducter | Nothing outward |

| Exit | Means (the same for every verb) |
|---|---|
| 0 | Done, or nothing to do |
| 1 | Couldn't run: no checkout, `gh` signed out, Ducter not reached |
| 2 | Usage: the command was mistyped |
| 3 | Something waits for a person: a Needs you card in Ducter, or a file with your own edits that `pull` left alone |
| 4 | A file doesn't read (CI can fail on it) |

`apply` is needed when you add an Auto or move one to you; after that, a merged change that does less
applies within ten minutes of the merge, with nobody asked. `whoami` in zh: **你的 runs-on：wey-gu**; not signed in to
GitHub: **还没登录 GitHub：先运行 gh auth login / Not signed in to GitHub: run gh auth login first**, exit 1.

**Asking.** Only `apply` asks, `[y/N]`, and only at a real terminal (stdin and stdout are TTYs, as D829
amended). Without one it never binds or ends anything: it looks now and files the asks, and says so. No
`--yes`, no `--force`: nothing in a bound Auto can differ from its file without a name (§5.5), so there is
nothing to overwrite, and every difference resolves by a merge, a close, `pull` or a tap. No lockfile.

### 8.1 `ducter auto plan`

```text
$ ducter auto plan
nowledge-co/flow: your working tree against main at 7c41e0a

  pr-babysitter.md     wey-gu's (not yours)
    max-per-day: 6 → 10              does more: after the merge, waits for wey-gu to say yes
    never: added                     does more: after the merge, waits for wey-gu to say yes
  bug-triage.md        wey-gu's
    changed in Ducter, carried by PR #12: tells-you
  weekly-papers.md     wey-gu's         runs as written

Nothing is applied from a working tree.
```

```text
$ ducter auto plan
nowledge-co/flow：你的工作区对比 main 上的 7c41e0a

  pr-babysitter.md     wey-gu 的（不是你的）
    max-per-day（每天最多）：6 → 10       多做：合并后等 wey-gu 点头
    never（绝不做）：新加了               多做：合并后等 wey-gu 点头
  bug-triage.md        wey-gu 的
    在 Ducter 里改了，PR #12 带着：tells-you（什么时候告诉你）
  weekly-papers.md     wey-gu 的        和文件一致

工作区里的改动不会生效。
```

A file that doesn't read is named as the copy on this disk, its path and its commit (or "not committed"
when it has changes): `  weekly.md   auto/weekly.md at 7c41e0a doesn't read, line 7: max-per-day is a whole
number from 1 to 30, like 6` / `  weekly.md   7c41e0a 上的 auto/weekly.md 第 7 行读不了：max-per-day 是 1 到 30 的整数`,
exit 4. Plan reads only the file it is given. When that file reads but an earlier commit didn't (§5.4,
step 5), the older copy is context under its row, never the file's own error: `Ducter is still running the
version at 1a2b3c4; the file at 9f8e7d6 didn't read: {why}` / `Ducter 还在按 1a2b3c4 的版本跑；9f8e7d6
的文件读不了：{why}` (2026-12-09: a fixed file of 1977 characters was shown as the refused commit's 2097).

### 8.2 `ducter auto apply`

```text
$ ducter auto apply
nowledge-co/flow, main at 7c41e0a, 4 files in auto/

  pr-babysitter.md     yours, wey-gu   the file says what it does today: binds, nothing changes
  bug-triage.md        yours, wey-gu   new: waits on a Needs you card in Ducter
  weekly-papers.md     run by kai  not this computer
  release-notes.md     run by ai-now       not Ducter

From now on their rules change in these files, or in Ducter, which opens the pull request.
Apply? [y/N] y
Done: 1 now follow their files. 1 wait for your Go in Ducter.
```

```text
$ ducter auto apply
nowledge-co/flow，main 上的 7c41e0a，auto/ 里 4 个文件

  pr-babysitter.md     你的，wey-gu    文件写的就是它现在做的：绑上，什么都不变
  bug-triage.md        你的，wey-gu    新的：在 Ducter 的待你处理里等你点头
  weekly-papers.md     由 kai 跑   不是这台
  release-notes.md     由 ai-now 跑        不是 Ducter

以后它们的规则在这些文件里改，或者在 Ducter 里改，Ducter 会开 PR。
照这样做？[y/N] y
好了：1 个现在照文件跑了。1 个在 Ducter 里等你点头。
```

**Done** says what the Go did, part by part, and leaves out a part that is zero (D891; on hel an Auto
that already followed its file read "0 follow their files"): **{n} 个现在照文件跑了 / {n} now follow
their files** · **{n} 个本来就照文件跑 / {n} already followed their files** · **{n} 个按文件改了 / {n}
took what their files changed** · **{n} 个在 Ducter 里等你点头 / {n} wait for your Go in Ducter** ·
**绑上的频道：{channels} / Channels bound: {channels}**; nothing at all is **好了。/ Done.** Each bind that
didn't go has its own line, **{path} 没绑上：{error} / {path} didn't bind: {error}**.

Exit 3 when anything waits for a Go. Without a terminal: **不在你自己的终端里，什么都没绑。已经看了一遍文件，要你定的在 Ducter
里等你。/ Not your own terminal, so nothing was bound. The files were read once; anything for you to
decide waits in Ducter.** `--prune` adds **文件删掉了，暂停着：{file} → 结束 / File deleted, paused: {file}
→ ends** to the plan before the question.

What apply does per file:

| The file | Apply |
|---|---|
| Someone else's | Lists it; never touches it |
| Kept by another runtime (`ai-now:…`) | Lists it as **run by {runtime}**; never touches it |
| Bound here, same blob | Nothing |
| Bound here, newer | What reconcile does, now (§5.4) |
| Not bound; an Auto on this computer matches it exactly (export equals the file) | Binds on `y` |
| Not bound; an Auto here has its title or address but differs | Binds on `y`, applies what does less, files one ask for the rest |
| Not bound; nothing here matches | A new Auto: one ask in Ducter, **从 flow 开始跑「{title}」吗？/ Start "{title}" from flow?** (a watch can't be made from a file: it is made by talking, then exported) |
| Names this computer, kept elsewhere until now | A takeover: one ask; the address moves on the Go (§6.2) |
| Deleted, paused here | Listed; `--prune` ends it on `y` |
| First apply for this repository | Files the standing go for writes (§3) |

### 8.3 `ducter auto pull`

```text
$ ducter auto pull
Fast-forwarded main to 7c41e0a.
  pr-babysitter.md     brought in Ducter's change: max-per-day 6 → 4 (PR #12)
  bug-triage.md        runs as written
  weekly-papers.md     has your own edits: left as it is
Start a branch for your change. When it merges, PR #12 closes by itself.
```

```text
$ ducter auto pull
main 快进到了 7c41e0a。
  pr-babysitter.md     带进了 Ducter 里的改动：max-per-day 6 → 4（PR #12）
  bug-triage.md        和文件一致
  weekly-papers.md     你自己改过：没动它
在新分支上改。合并之后，PR #12 会自己关掉。
```

The CLI reads the checkout and your own Ducter does the rest; each verb's plan is computed by the
home, so the CLI and every client say the same thing. Where the pending changes come from: your own
Ducter's Log when it is that file's keeper; otherwise Ducter's open pull request for that file, read
from GitHub through your own Ducter's `gh` (its file against the default branch). So a teammate pulls a
keeper's change without reaching the keeper's computer. Pull never
commits, never switches branches, and never overwrites a file with uncommitted edits (exit 3). It
fast-forwards only the default branch, only when checked out and clean; on another branch it writes the
pending changes onto that branch's files.

### 8.4 `ducter keep export` (the older file; `ducter auto export` writes skills, §0.1)

`export <auto>` prints one file, as D829 built (now `auto: 1`, with `runs-on` filled as `<login>`, or `<login>/<name>` when that person runs more than one Ducter).
`export --all` writes every Auto on this computer that isn't bound into `auto/` (or `--dir`), skips any
file that exists, and prints what it wrote, then the suggested CODEOWNERS lines, which it never writes:

```text
Wrote 2 files to auto/:
  pr-babysitter.md     PR babysitter
  bug-triage.md        Bug triage
Each says runs-on: wey-gu. Commit them in a pull request; once it merges, run ducter auto apply.
So you review every change to them, add to .github/CODEOWNERS:
  auto/pr-babysitter.md     @wey-gu
  auto/bug-triage.md        @wey-gu
```

```text
写好了 2 个文件，在 auto/ 里：
  pr-babysitter.md     PR babysitter
  bug-triage.md        Bug triage
每个都写着 runs-on: wey-gu。用一个 PR 提交；合并后运行 ducter auto apply。
想让以后对它们的每个改动都经你审，把这几行加进 .github/CODEOWNERS：
  （同上）
```

### 8.5 `ducter auto try` (phase 2)

One round on this computer from a file in the working tree: the file's `accounts` withheld, the agent in
its read-only mode in a scratch worktree, every outward act shown as **本来会：{act} / Would have: {act}**.
It says how strong that is: an agent with a shell can still reach the network (principle 18).

## 9. Handing work across people: the hand-off limit (phase 2)

A teammate's agents hand work to an Auto by its `inbox` (D609), never by its keeper's computer. With
`hands-to` and `takes-from` (`auto: 2`), one person's Auto hands work to another's. Each hand-off and each
Bridge message an Auto sends carries how many hand-offs between agents came before it with no person in between. A
person's own message resets it. Past **6**, the receiver declines with that reason (D609 `declined`),
and each keeper hears it once: **转了 6 手还没有人看过，先停下了：{item} / Passed on 6 times with no person
in between, so it stopped: {item}**. `ducter auto plan` draws the `hands-to` graph across every file in
`auto/` and refuses a cycle with exit 4.

### 9.0 A chat channel bound to an inbox (D856)

A team may bind a Slack channel to an Auto's `inbox` in the repository's `channels.md` (`| Channel |
Channel id | Feeds inbox | Auto |`), The keeper's `ducter
auto apply` reads it, and their Ducter's own Slack app carries the channel: a thread's first message
is an `act` to the inbox, its replies and reactions follow-ups on the same conversation, the Auto's reply
goes back into the thread. To an Auto this Ducter runs it is the same inbox path as Bridge mail; to one on
another runtime it is real Bridge mail. An Auto this Ducter runs is found by its name or by its address
(D1017: an imported Auto is named by its title while its address is its inbox), and a post queued as mail
to an inbox this Ducter turns out to run goes into it on the next flush. It widens nothing: what arrives is work, bounded by the Auto's
own file. Details: `channels.md` §18. The sender is the chat app's own id and name (D909
retired the people table).
Since D883 the binding is the owner's go for work arriving there: each new post is read
once (thanks and chit-chat make no item), and the home opens the Auto's task itself, under its daily
cap; the poster hears 收到, one question if needed and the outcome in the thread, and the owner's partner
wakes only for a yes the Auto asks or a failed task (`channels.md` §18.1).

A Feishu / Lark group binds the same way (D884): its `chat_id` in the row (`| 报销群 | oc_… |
expenses |`); the keeper's own
Feishu app carries it, and the Auto's reply goes into the message's thread with its name first, since
Feishu shows only the app's. For a finance lead whose team lives in Feishu it starts with four more
permissions on the keeper's app and the app @-added to 报销群; nothing to learn for the colleagues
who post there. Details: `channels.md` §19.

### 9.1 Between runtimes (described, not built)

An Auto run by ai-now hands work to one run by Ducter the same way any agent does: Bridge mail to the
Ducter Auto's `inbox`, in the Mem Space they share. No runtime calls another's computer or API. On the
Ducter side the mail is a D609 hand-off record (given → taken → done | returned | declined), and the
outcome goes back as Bridge mail to the sender's address, in the Space it came from. The other
direction is the same: a Ducter Auto hands work to an ai-now Auto's address. Three things make it work
across runtimes, and SPEC §7 asks every runtime for them: the hand-off count travels in the Bridge message's
metadata, so the cap of 6 holds across runtimes (a person's own message resets it); `takes-from` names
addresses or a Space, never a runtime; and a runtime that receives work it can't take declines with a
reason, never silently. What Ducter can't check: whether ai-now honours the hand-off count. Until it does,
Ducter counts only the hand-offs it sees.

## 10. The rename to Auto

**The convention.** **Auto** names the kind and the section (zh also **Auto**); each one is called by its
own name ("PR babysitter", 「每日研究」). English never makes it plural ("autos" reads as cars): a count
says **Auto {n}**, a sentence names the items or says "every Auto". The word is reserved for the kind:
an automatic choice elsewhere stays **自动 / Automatic** (`newtasks.auto`), never "Auto". The partner's
verb in its own sentences stays **照看 / look after** (好，我来照看：…), as D525 found it reads best.

**What stays internal:** the `Keep` type, `KeepBody`, the Log stream `keep:<id>`, the frames `keep`,
`keep_action`, `keep_export`, `keep_adopt`, `OnHand.keeps`, the files `keeps.ts`, `keep-spec.ts`,
`keep-specs.ts`, and the partner tools' names `keep_make`, `keep_list`, `keep_change`. Their descriptions
say what the person calls it, so the model never says "Keep" to them; that is a description change, so
the D175 eval is owed.

**The shown words** (keys in both clients unless marked):

| Key | zh before → after | en before → after |
|---|---|---|
| `keep.section` | 看守中 → **Auto** | Looking after → **Auto** |
| `keep.kicker` (the partner's name) | %s 看守中 → **%s 的 Auto** | %s is looking after → **%s's Auto** |
| `keep.life.on` | 看守中 → **运行中** | On (unchanged) |
| `keep.stop`, `keep.stop.go` | 结束看守 → **结束** | End (unchanged) |
| `keep.stop.keep` | 继续看守 → **留着** | Keep it (unchanged) |
| `keep.card.firstEver` | …在「任务」的「看守中」里… → **…在「任务」的「Auto」里…** | …under Looking after… → **…under Auto…** |
| `keep.peers.link` | 看守中 → **Auto** | Looking after → **Auto** |
| `keep.file.gone`, `keep.file.goneNoCommit` | (changed by the pause, brief d) %s 删掉了它的文件，先暂停了 / 它的文件删掉了，先暂停了 | Its file was deleted at %s, so it's paused / Its file was deleted, so it's paused |
| `mention.group.keeps` | 看守中 → **Auto** | Looking after → **Auto** |
| `slash.keep`, `slash.keep.chip` | 照看 → **新 Auto** | Look after → **New Auto** |
| `og.tab` | 看守中 → **Auto** | Looking after → **Auto** |
| `og.link` | 看守中 %d 个 → **Auto %d 个** | Looking after %d → **Auto %d** |
| `og.empty` | 现在没有看守中的事。… → **现在没有 Auto。让它每天、每周做点事，或者一直盯着什么，它就会在这里。** | Nothing to look after right now. … → **No Auto yet. Ask for something every day or every week, or to keep an eye on something, and it shows here.** |
| `day.after.keep` | 开始看守「%s」 → **「%s」开始跑了** | Started looking after "%s" → **Started "%s"** |
| `ag.kimi.terms` | …排进例行任务或看守 → **…排进例行任务或 Auto** | …in routines or Keeps → **…in routines or an Auto** |
| `protocol/src/harnesses.ts` (Kimi's line) | …排进例行任务或看守 → **…排进例行任务或 Auto** | (unchanged) |
| `protocol/src/tidy.ts` `looking_after` | 看守中 → **Auto** | (its en) → **Auto** |
| `KEEP_SPEC_FIELD_WORDS.keeper` (protocol) | 由谁看守 → **在谁那儿跑** (`runs-on`) | who keeps it → **runs on** (`runs-on`) |
| CLI `help.keep` → `help.auto` | …把 Ducter 看守的一件事写成仓库里的文件… → **auto plan \| apply \| pull \| export：把 Auto 放进仓库，在仓库或 Ducter 里改** | → **auto plan \| apply \| pull \| export: keep each Auto in a repository and change them there or in Ducter** |
| CLI `usage.by.partner` | 伙伴开的（含看守中的） → **伙伴开的（含 Auto）** | The partner (and what it is looking after) → **The partner (Auto included)** |
| CLI `usage.looks` | …看守的每一轮… → **…Auto 的每一轮…** | …a Keep's rounds… → **…an Auto's rounds…** |
| CLI `move.send.frozen` | …定期做的事和看守都停下… → **…定期做的事和 Auto 都停下…** | (its en, "looking after" → "every Auto") |
| core `keeps.ts` `heldElsewhere` | …单独为它开的看守到此结束… → **…单独为它开的 Auto 到此结束…** | (its en, likewise) |
| core `ws.ts` errors | looking after is not available → **Auto is not available** | |

**Docs** (one word, Auto, where they now say Looking after, standing job or Keep): `docs/on-hand.md`,
`docs/past-tasks.md`, `docs/at-and-slash.md`, `docs/apps.md`, `docs/settings.md`,
`docs/waiting-and-routines.md`; the file section of `on-hand.md` points to `auto.md`. They change
with the build (brief c), since a doc says only what is built.

## 11. Flows, step by step

**11.1 First setup (the author, two computers, flow empty).** `git clone nowledge-co/flow`, then
`ducter auto export --all`, which writes `auto/pr-babysitter.md` and `auto/bug-triage.md` with
`runs-on: wey-gu`. Copy flow's README template, add the CODEOWNERS lines, open a pull request and
merge it. Then on hel, `ducter auto apply`: both files equal what runs, so it binds them on `y` with no
change, and files the standing go for writes. One tap allows it, and both files' statuses turn
**runs as written**.

**11.2 A change by talking.** At night: "babysitter 每天最多 6 个". It applies at once, and the partner
says the line from §5.2. PR #12 has one changed line, and the status reads **changed in Ducter, PR #12**.
In the morning Kai merges it, and the status turns to runs as written.

**11.3 A teammate edits.** Kai runs `ducter auto pull`, which brings in PR #12's line. Kai branches, adds
a sentence to the words, and runs `ducter auto plan`, which shows one line that lets it do more. Kai's
PR #13 merges. Ducter's PR #12 closes as carried by #13. The words wait for the author's tap, and the
status says **waiting for wey-gu to say yes**. He taps **Apply the file**.

**11.4 A new Auto.** Kai writes `auto/release-notes.md` with `runs-on: kai` and opens a pull
request, which merges. On Kai's computer, `ducter auto apply` shows "new: waits on a Needs you card in Ducter".
Kai taps on the phone, and it runs.

**11.5 The keeper is away; the work moves.** hel is down. A pull request changes `runs-on: kai`.
Kai's `ducter auto apply` files the takeover. Kai taps, and the address moves, if it can (§6.2). When hel
comes back, its first look sees the new keeper's status and ends its copy with one line.

**11.6 Someone leaves.** Their `gh` loses flow. After 24 hours each of theirs pauses with one ask. The team
reassigns each file by pull request (11.5) or deletes it. A file whose keeper hasn't written a status in
7 days shows on the plan as **{keeper} 七天没有消息了 / no word from {keeper} for 7 days**.

**11.7 A teammate closes Ducter's pull request.** The team disagrees with the author's narrowing. What
the narrowing changed waits for his tap (§5.3). Until he taps, the Auto keeps his value, and the status
says so.

## 12. Tradeoffs, each with the alternative not taken

| Choice | Costs | Alternative not taken, and why |
|---|---|---|
| Talk applies at once on a bound Auto (amends D829 (5)) | For a while, what runs differs from the file. Every such difference is named, in a PR | D829's refusal. It is safe, but not the convenience the author asked for. A merge before any change punishes the person who owns the Auto |
| Ducter's PR is code (`gh api`), not a task | It patches only fields; a change it can't express as fields is out of scope (none exists: every rule is a field) | A task drafting the PR with an agent: slower, costs tokens, and can touch other lines |
| A field held in an open PR isn't moved by a newer file | A teammate's merge to that field waits for the PR | The file wins at once: the keeper's own change would undo itself under them |
| A closed PR's narrowing undo waits for the keeper | A team's "no" takes one tap to take effect | The file wins at once: a teammate could widen the keeper's computer (D61) |
| State as commit statuses, no file | A status is per commit; no single page lists every Auto | A generated `STATUS.md` pushed by the keeper (§3, rejected); a dashboard issue later |
| `pull` overlays pending changes on the working tree | It writes files people didn't edit themselves | `gh pr checkout` of Ducter's PR: one PR at a time, and nothing when there is no PR |
| Delete pauses (amends D829 (4)) | An Auto whose file was deleted lingers until ended | Stop at once: a teammate's PR would end someone's work for good |
| A new Auto from a file waits for a tap | Starting one takes a tap after apply | A terminal `y`: any agent with a shell can type it (D829 amended) |
| `runs-on` names a person's Ducter (`<login>`), not a computer | A person with two Ducters writes a name; moving work between their own computers needs no PR (`ducter: computer`) | A role (`on-call`): a rotation would silently change whose credentials act |
| git is one Auto's chosen home (D882), never every team's, and never a mirror of another home | No team-wide view of Autos kept elsewhere; a move between homes is a one-time step | A repository for every team's Autos (D831 (2)): a wall for a non-engineering team; or a Mem Space home with git as a mirror (research/private/294): two truths and a sync |
| The name Auto (the author's call) | Research/268's raters preferred Helper; Auto says less about judgment and ends | Helper (268's pick): it collides with the address kind's existing word and reads as another AI to talk to |

## 13. Against the principles

| Principle | Holds? | Note |
|---|---|---|
| 1. The Log is the truth | **Amended sentence** | An Auto's rules may live in a file in a repository; a change made in Ducter is held in the Log until its pull request merges; the binding and every round stay in the Log |
| 7. Attention | Holds | A teammate's Ducter shows nothing. The keeper hears one line per change and one ask per widening |
| 14. A rules file is optional | Holds | Unchanged |
| 16. Waits are code | Holds | Reads, diffs, PRs and statuses are code |
| 17. Identity is user data | Holds | Each computer acts with its own person's sign-ins. Nothing is shared but the repository |
| 18. Scope credentials, gate effects | Holds | Secrets by name only. Writes to flow sit behind one standing go; widenings behind the keeper's tap |
| 21. Model judges, code guards | Holds | Code checks the keeper, shapes, ranges, the turn's author and the hand-off limit. Any change to words waits |
| D61's floor | Holds | §6.1 |

## 14. Build plan

| Brief | Owns | Runs |
|---|---|---|
| **a**, the CLI | `protocol/src/auto.ts` (the shared contract, types only), `cli/src/auto-cmd.ts`, `args.ts`, `main.ts`, `cli/src/i18n.ts` (its new lines and §10's CLI rows): it reads the checkout and shows what the home computed | In parallel |
| **b**, the home | `protocol/src/keep-spec.ts` (`auto/1`, keeper, the line-preserving patch, its field words), `protocol/src/keeps.ts` (the page's standing), the same contract, `core/src/keep-specs.ts`, `keeps.ts` (talk on a bound Auto, `pending`, §10's core rows, the tool descriptions), new `core/src/auto-git.ts` (pull requests and statuses), `ws.ts` (the frames), `partner` (the turn's author; the D175 eval) | In parallel |
| **c**, the rename | §10's rows on the web and the Mac, `protocol/src/{harnesses,tidy}.ts`, `docs/` | In parallel |
| **d**, the page | The page's lines for §5.5 and the pause on both clients, shots | After a, b, c merge |
| **e**, the open format | `auto: 1` with the `ducter:` block, the `[<runtime>:]` prefix on `runs-on`, the new field names with the earlier ones read forever, neutral `auto/<name>` status and branch, other runtimes' files shown as run by them (§4) | After a, b, c merge; before d |
| **f**, phase 2 | `try`, `auto: 2` (`hands-to`, `takes-from`, `skills`), the hand-off limit, the plan as a PR comment | Later |

Merge order: **a → b → c → e**, then d. `a` and `b` add the contract in `protocol/src/auto.ts` (and its one
export line) byte for byte, since both briefs carry it, so git merges the identical additions cleanly.
`c` touches no file that `a` or `b` owns.
