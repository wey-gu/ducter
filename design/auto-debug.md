# Debug an Auto from where it stopped (D946)

An Auto's run stops, asks, or is refused. The person who owns it should be able to see why, change
the rule that stopped it, and have the running run use the new rule, all from the place it stopped.
No separate debugging tool, no new object, no new state: the existing card, the existing report,
the existing pull request Ducter already writes for an Auto (D831), and one line in the thread.

On 2026-12-09 the author debugged mem-release by ssh, sqlite, CI logs, hand edits to the flow
repository and rules relayed to the running task by hand (research/304). This note is the loop that
replaces that.

## Who, what they feel, how it starts

1. **Who.** The owner of an Auto: the heavy multi-agent developer who wrote mem-release first; also
   the consumer who made an Auto by talking and later bound it to a file; never a fresh user (an
   Auto bound to a repository is not a first-day thing). A colleague in the thread sees only the
   thread's lines.
2. **What they feel.** Before: 卡住了，不知道卡在哪 (stuck, and not knowing where), then the grind of
   finding the rule, editing it, and telling the run. After: 放心 (trustworthy: it names exactly what
   stopped it, a link to that line), 顺滑 (smooth: one tap or one sentence to change it), 惊喜 (the
   run that stopped carries on with the new rule by itself). Nothing new to learn: the card and the
   thread they already read.
3. **How it starts.** At the moment it stops. The card (or the thread line) already says what
   stopped it; there is nothing to open or set up.

## Phase 1: why it stopped

When an Auto's run reports `needs_input`, `blocked` or `failed`, Ducter puts a `stop` on the report
(set by code, never by the task) and copies it onto the question's card.

| What stopped it | Who names it | The link |
|---|---|---|
| Ducter's push gate (a question with step `branch_push`) | code | the Auto's file at the applied commit, at its `push:` line; the ref is the task's branch when Ducter knows it |
| Ducter's PR gate (step `pr_open`) | code | the Auto's file at the applied commit |
| A widening waiting for the owner's Go (the file adds the push the run needs in a newer commit, D939 A) | code | the file at the waiting commit, at the added entry's line |
| A rule of the Auto's file or a document it names | the task: report `rule` {file, section, line, quote ≤160} | built by code from the Auto's repository and the applied commit, only when that path exists there (from the file's folder first, then the root, D942 (3)); a line the task didn't give is found from its quote. A path that isn't there keeps the task's words with no link. Never a model's URL. |
| An outside check (a CI admission such as mobile_promotion) | the task: report `check` {name, url} | the run page the task gave, https only |

The Ready check's held round already names itself in its own line (D890); it is not repeated here.

Where it is said:

- **The thread** (D939): under the line it already says (先停在这儿：… / a question / 在等 {owner} 在
  Ducter 里确认：…), one more line, one sentence that starts **卡在 … / Stopped at …** (e.g. 卡在 Ducter 的推送关卡：Auto 文件的 push 里没有 {ref} / Stopped at Ducter's push gate: {ref} isn't in the Auto file's push list; 卡在 {file} 的 {section} 一节：「{quote}」 / Stopped at {file}, {section}: “{quote}”), and the link. No stacked labels, no line number or § (the link carries the line), no field syntax (the push list).
- **The card in Ducter** (needs_input): the same line under the question, with **看这条规则 / See the
  rule** (or **看检查结果 / See the check**) and **改这条规则 / Change this rule**, both quiet text
  buttons of the existing card. No button for the PR gate or a check: there is no rule of the Auto's
  to change.
- **The partner**: a blocked or failed report carries the stop in its rendering, so it can say it.

The brief of an Auto's run (`autoRunBrief`) tells it when to pass `rule` and `check`.

## Phase 2: change this rule

Two doors, one path (keep-specs' `proposeRule`, the D831 writer):

1. **改这条规则 / Change this rule** on the card sends 改一下这条规则 / Change this rule as the
   person's tap, with the card's stop on the turn (`user_msg.keep.rule`). The partner asks what it
   should say if that isn't clear, then calls `keep_change` with `rule` {file, find, replace, said}.
   `said` must be the person's own words from their latest messages (never relayed, D943); code checks it.
2. **"From now on …" in the thread**, by the owner's own linked account (D939 G, now marked on the
   Log as `binding.owner`). The run relays it with report `rule_change` {said, file, find, replace, also};
   code checks the words are a message the thread marks as the owner's, else nothing opens. The
   untrusted task never writes the repository.

`proposeRule` (code guards; the model drafts):

- only the Auto's own file, the policy documents it names, and (D957) the Markdown files those link to
  in the same repository, such as the tables it keeps (blast radius; the owner merges every one);
- **one rule change is whole (D957):** `also` carries up to five more edits the same rule needs before
  a run can follow it (a table's move beside the policy line), all in one pull request; every edit
  lands or nothing opens. The run's brief says so, and that a new rule overriding a step in another
  document says it in its own words;
- each `find` stands exactly once in its file at the default branch's head (a miss returns the file's
  text so the partner can quote it exactly);
- an Auto file must still read after the edit;
- writes need the standing `auto_write` (D891); without it, the existing ask for it;
- one commit on `auto/<stem>-rule` (`-2`… when someone else's work is there), one pull request
  quoting the words, never the default branch.

The card: **「{title}」改规则的 PR #{n} 开好了，改的是 {file}。合并之后才照新的跑。 / The pull request
that changes a rule of “{title}” is open: #{n}, in {file}. It runs the new way only once it's
merged.** It shows every edit, each under its file (**原来 / Before**, struck; **改成 / After**) and **照这句话：「…」 / From
the words: “…”**. Go **去 GitHub 合并 / Merge on GitHub** opens the PR; Hold **关掉这个 PR / Close
this pull request** closes it. No default. Merged or closed on GitHub, the card settles by itself at
the next look. The thread hears **提了一个改规则的 PR：{url}，{owner} 合并之后才照新的来。 / I opened a
pull request that changes the rule: {url}. It applies once {owner} merges it.**

Merging stays the owner's: never self-accepted (neo-corp's yes rule).

## Phase 4: the running run uses it

A run reads its rules **at the applied commit**, never from a working copy (12-09: the run read
`~/flow/release/policy.md` from a checkout that changed mid-run, research/305). Its brief names the
Auto's file and each policy document with that commit and the read command (`gh api …?ref=<commit>`
or `git show <commit>:<path>`); the brief is in the Log, so which commit it read at is recorded.

A newer version reaches a live run only one way: when the home applies a newer file (a narrowing at
once; a widening only after the owner's Go) or sees a policy document's blob change (one cheap look
per document at each reconcile; the first only records it), each live run of that Auto is told once,
before its next step (a steer):

> Your Auto's rules changed at {commit}: {what}. Read them again at commit {commit} (gh api …) before
> your next step, and go on by them from here.

`{what}` is built by code from the diff: the file's field names (`ducter: push`, `when`…), the
headings of the words' sections that changed (`§ Approvals`), or the document's path. Its thread
hears **规则改了：{what}，这次运行接着用新的。 / The rules changed: {what}. This run carries on with the
new ones.**

## Left out

- Replay (phase 3) is researched separately (research/305): not here.
- The Mac app's card: the stop line and Change this rule are on the web and phone client only;
  the Mac shows the card's question as before (`todo.md`).
- A blocked report has no card of its own today: its stop is said in the thread and by the partner,
  and Change this rule is a sentence there, not a button.
- A policy document named outside the Auto's repository is not pinned or watched.
