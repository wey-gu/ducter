# 在你交代的事里直接做 / Goes ahead inside what you handed over

What a task may do without asking, tied to the goal the person handed over. **Status: built (D1135, D1222,
2026-12-28); replayed against real answers, not yet tried live.** Evidence: [`research/321`](../research/321-goal-scoped-permission.md),
[`research/339`](../research/339-questions-that-earn-attention.md).

## The person first

- **The heavy developer** hands over a week of fixes and leaves. *Before:* each push, pull request and
  rerun waits for a tap; the work stops for hours on things they already asked for. *After:* it goes
  on, and what reaches them is a real choice. 放心: every step is in Done for you with their own words.
- **The consumer** rarely meets it: nothing here covers mail, money or messages. Those still ask.
- **The fresh user** sets nothing up and meets nothing: the work simply goes on. What went is in Done for you.

## The shared cause

Permission today hangs on a kind of step, an owner, one task or one Auto (`standing.ts`). Work moves
through several tasks and is retold at each hand-over, so the task that asks can't show it is still doing
what the person asked. It asks again, though they answered at the start.

## The goal, one record

A **goal** is made by code when work starts, from exactly one of:
1. the person's own message that opened the work;
2. their words in an Auto;
3. their own Go on a card that names the work (a pull request, an issue, a hand-over).

It holds a pointer to those words, the repositories they or that card name (else the one the task was
opened in), and the items it covers. `task_open` and a hand-off carry the goal's id. A hand-off can
narrow a goal to its item, never widen it: another repository gets none. Relayed, forwarded or shared words, a brief, a report and another agent's
message never make one. No goal, no default: the task asks, as today.

## What it covers

| Goes without asking | Still asks |
|---|---|
| Push the work's own branch | The base or a protected branch, a force push, deleting a branch |
| Open the work's pull request | A repository the person can't write to |
| Rerun its checks | Skipping or passing by a check, a review or a rule |
| Progress on the related pull request or issue | A message to a person or a chat, a new issue, closing one |
| Mark it ready once reviewed | Approving, `/lgtm`, merging: each repository's own flow decides |
| Edit its own pull request's text, labels and pictures | A label that approves, or that holds or lifts a hold |
| Hand the goal's work to the person's own agents, in the same repository | A colleague, an agent that isn't theirs, or anything that holds from now on |

Also always asked: spending, deleting data, keys and sign-ins, publishing or deploying, a choice between
outcomes, anything beyond the goal.

## Before a question reaches the person

One read, in one place (`core/src/ask-gate.ts`, `ask-door.ts`), before any card is made: a task's
question in `report_to_main`, and the partner's own in `ask`. A question earns the person's attention only
if a no is plausible, it matters to them, and Ducter can carry the answer out. What comes of it:

| | When | What happens |
|---|---|---|
| **go** | a step of the left column above, inside work they handed over | it goes on; Ducter takes the step where the task can't |
| **answer** | their own words, or an earlier answer, say it already | their words go back to the asker, with every condition in them |
| **own** | how the work is done, undoable, and they would see no difference | the task takes a careful expert's way and says so in its report |
| **waiting** | the same matter is in front of them already | nothing is added |
| **asked** | they answered this very matter in words, or held it, and nothing is new | no second card; nothing is let go either: the asker keeps every safeguard and finds the way that needs none loosened |
| **elsewhere** | neither the asker nor Ducter could carry a yes out | the asker finds who can, or says what can't be done |
| **ask** | everything else; unsure, slow (75 s) or failed | the card, as before; on a matter asked before, with **和上次问你的不同：… / What is new since you were last asked: …** |

**The model judges meaning, once:** every act a yes sets going, which words handed the work over, whether
any words answer it, whether any hold it, whose decision it is, who could carry it out. It gets the
question, how the work came about, and up to 24,000 characters of the person's own words: all of those tied
to this work by record, the latest 40 others, and the older ones that share the question's terms.

**Code holds the rest:** every act must be in the left column (one other act keeps the whole question on
the card); a quote must be found in their words as it was said; a tap covers only what its card named; the
repository must be the work's own and one they can write to; never a shared branch; a task that carries
outside words (D780) stands only on what ties the person to it by record, and Ducter pushes for it; ready
needs another task's review of the present commit and no hold label (without one the task hears so once,
then it is a card); more than six steps on one hand-over in ten minutes asks. "Waiting" and "elsewhere"
are said at most twice on one matter, "asked" once; then the person sees it.

**Never read, always the card:** a payment, a sign-in, a key, a form, a device, a picture, an Auto's own
stop, what any agent brings over Bridge (the person's own too) or a teammate asks for, and everything in the right column.

Each read is one `ask_read` in the Log: what came of it, why, the acts, the words it stands on. It
replaces three: the silent goal check (removed, with its trial file), the stand-in's own session on every
question read here, and the second look at a repeat. D1120's per-Auto ready permission still goes first.

## Work that came through someone else's words

D780 keeps a task that carries outside words from pushing by itself, and no standing go reaches it. The mark
stays, the words stay data, and the task's own `git push` is still refused. Ducter takes the covered steps
for it only when the person's own words or their own Go are tied to it by record. An outsider's request
with no such Go asks every time.

## Finishing what was reviewed: a permission the person keeps

Not a default, and no part of the read above. The person says it, or taps Go on a card that says it, for
named GitHub owners or repositories (`pr_finish` in `standing.ts`); it is listed under **不用问我的 /
Without asking** and taken back there. Then Ducter, never a task (`core/src/pr-finish.ts`), finishes a pull
request when all of this holds on GitHub's present facts, read again right before the step:

- the person's own account opened it (their tasks' do too), from the repository itself, in a named place they can write to; not a draft;
- another task than the writer reviewed the present commit, by record, and a model reads that it passed;
- every check is green, none is still running, and at least one ran;
- no hold label, no changes requested, no open review thread, nobody still asked to review; no words of the
  person's hold it and no comment asks to wait;
- the repository's own files ask for no named person's approval (AGENTS.md, CONTRIBUTING, CODEOWNERS at its base; unreadable or too long: ask).

**How it is merged is read from the repository:** its last 15 merged pull requests. One bot merged four in
five of them and answered `/lgtm` with its own label on two or more: Ducter posts `/lgtm`. People merged every
one: Ducter merges at the reviewed commit, pinned. Anything between, or a merge queue: ask. It looks every
three minutes and when a task asks. Each one is in Done for you with the review it rests on.

**Accepted risk:** a comment that lands after the last look isn't seen before the merge; seen after, it is
said. `/lgtm` can't name a commit, so one pushed in that second is said too.

## What the person sees

- **No card, and nothing at the time.** **Done for you** lists the step, with **你交代过：「…」 / You handed this over: “…”**; a choice of method is in the task's report.
- **Settings › Partner:** a switch, **在你交代的事里直接做 / Goes ahead inside what you handed over**.
- **"先问我" / "ask me first"**, about one task or everything, holds at once and stays until taken back. It
  also stops every kept permission it covers, and stands under **先问你 / Asks you first**: **先问我，放行过的也不例外 / Ask me
  first, even about what I let go**.

## What it can still get wrong

- A reply that would have been "yes, and also…" is never given when nothing is asked (2 of the 42 replies in the replay).
- A limit only the asker knows of, and doesn't mention, can't be seen.
- The partner's question in plain prose, outside `ask`, isn't read.
- `next-step`'s own cards about a stalled Auto are made elsewhere and aren't read either.

*Tradeoff:* a wrong pass puts a branch, a pull request or a comment in front of the team before the person
saw it. *Alternative not taken:* a longer list of kinds to always allow; it can't tell work the person
handed over from work they didn't.
