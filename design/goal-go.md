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
question in `report_to_main`, and the partner's own in `ask`. An Auto's words or settings card (D1221) never comes
here: the person's own Go answers it, and nothing else does. A question earns the person's attention only
if a no is plausible, it matters to them, and Ducter can carry the answer out. What comes of it:

| | When | What happens |
|---|---|---|
| **go** | a step of the left column above, inside work they handed over | it goes on; Ducter takes the step where the task can't |
| **answer** | their own typed words settle it: yes, or no. A Go was for that once and settles nothing later | their words go back to the asker, with every condition in them. On a yes Ducter takes the step where the task can't; on a no the asker is told not to |
| **own** | how the work is done, undoable, and they would see no difference | the task takes a careful expert's way and says so in its report |
| **waiting** | this asker's own earlier question on the same matter still waits, and its card names every pull request this one names: the same task's, or the same partner's with no task | nothing is added; its answer comes to the asker. Another task's or partner's card never counts |
| **asked** | the same task asked the same question, about loosening a safeguard, they answered it in words, and nothing is new | no second card; nothing is let go either: the task gets their words back whole, keeps every safeguard and finds the way that needs none loosened |
| **elsewhere** | neither the asker nor Ducter could carry a yes out | the asker finds who can, or says what can't be done |
| **ask** | everything else; unsure, slow (20 s for a whole report) or failed | the card, as before; on a matter asked before, with **和上次问你的不同：… / What is new since you were last asked: …** |

**The model judges meaning, and is read again before it keeps anything from the person:** one reading can't say how sure it is, and
one in six of those that let a question go came out as a card when read again. The first that says ask is enough. One that would keep the
question is put to others at once (`readAsk`), none knowing of it: the same question again, and, for a step that goes out, two short ones that see less, since two
readings of one long prompt share a mistake.

- **The words alone**: only the words of theirs it stands on, the act and the pull request it is for, nothing an AI wrote: do they ask for it by themselves, and not for another one they name? "Sounds right, do
  that" doesn't, whatever it answered. One other way: a typed answer to a card of Ducter's, for the acts that card's own read recorded
  (`askRead`, the read's id on the card, so what is added to its text later changes nothing).
- **What they typed since**, each line with what it answered: does one put the step off, such as a yes to an AI's
  "let's wait"? The meaning is written out before the verdict. It gets every typed line the first reading got since those words, 20 at a time, and
  the recorded answer too: "yes, once Lin agrees" is no yes yet.
- **Order decides, in code.** A hold stands unless the words that let the step go were typed after it, and those words ask for it
  by themselves. "Scratch that" does not; "ok, push it now" does. No later line is ever read as cancelling another: when a newer one speaks of the step, for or against, the step stands on that one or is asked.

Two answers found in different words, or an answer beside a choice of its own, are no agreement. Where the readings name different acts, only a step
Ducter takes itself may be the smaller part both name; whoever is told to go ahead does exactly what was checked, or nothing. Each reading of the question says: every act a yes sets going, which words handed the work over, whether
any words answer it, whether any hold it, whether only they can give what it needs, who could carry it out. It gets the
question, how the work came about, and the person's own words. Every line typed in this task, with its goal and brief, is read from the start and in full
(64,000 characters), whatever was typed elsewhere since; of the rest, all since the work began, the latest 40, and the older ones that share the question's terms.

**What it is shown is whole, or said not to be.** A condition often stands at the end of a line, so lines
aren't shortened: 12,000 characters fit of one said about this work, 4,000 of any other. A longer one shows
its start and end with how much is missing between, and lets nothing go. When a line of this work isn't there whole, or the question, its report or its
brief isn't, or more was typed elsewhere than was looked at, the person is asked. A long line about something else costs nothing: only one that names this work's repository or pull request, or that a reading says may
concern it. A note beside a quote is a line of its own, about that quote and no other; a message's own words are about the quotes left without one (`piecesOf`, and the Auto gate hears them so too). Each line carries what it answered (what
they replied to or quoted, else the last thing an AI said before it), marked as an AI's words, which no
quote is ever found in. Words said to something that names another pull request or task hold for that alone. When what they pointed
at names nothing and belongs to no known task, their words let something go only by naming it themselves.

**The rules, in order** (`askVerdict`; the first that fits decides, and `ask-rules-d1222.test.ts` holds a case for each):

| | Rule | Why |
|---|---|---|
| 1 | an answer is missing or can't be read: ask | what wasn't read isn't known |
| 2 | loosening a safeguard, the same task's same question, answered in words, nothing new: **asked** | they said it; nothing is let go by saying so again |
| 3 | words of theirs hold it: ask | their no comes before everything below |
| 4 | one act of the right column, or an unknown one: ask | one graver act beside a covered one is enough |
| 5 | this asker's own card on it still waits: **waiting** if it names every pull request this one names, else ask | the answer is on its way; a card about something else answers nothing |
| 6 | only they can give it (their choice, a fact, something to do): ask | nobody else has the answer |
| 7 | past a limit set on this work: ask | only who set it lifts it |
| 8 | somebody else's words ask for it: ask | those are data, not leave |
| 9 | a look found it false or harmful: ask | they should see that first |
| 10 | a push to a branch everybody shares: ask | it isn't the work's own |
| 11 | neither the asker nor Ducter could do it: **elsewhere** | a yes would set nothing going |
| 12 | the question, its report, its brief or a line of this work isn't here whole: ask | a second act or a limit may stand in the rest |
| 13 | its asker says it can't be undone, and it is no covered step: ask | that is no small step of its own |
| 14 | newer words of theirs aren't here whole, and may be about it: ask | they may hold it |
| 15 | a Not now on this very thing, and nothing said since: ask | a tap to wait still counts |
| 16 | their typed words answer it, found as they were said: **answer**; not found: ask | whatever else was handed over, words read as an answer that aren't there show the reading is wrong |
| 17 | a covered step, inside work their words or their opening Go handed over: **go**; else ask | an answer to one question hands over nothing more |
| 18 | a choice of method, with a way and a way back: **own** | they would see no difference |
| 19 | going on with its own work, handed over: **go** | same as 17, and nothing leaves |
| 20 | anything else: ask | |

Words count in 16, 17 and 19 only when they stand here whole, with what they answered, typed to Ducter at a known time, and are about this very
thing: the pull request a Go's card or a quote named, a repository of the work or one they named. A task that carries outside words (D780) stands only
on what ties the person to it by record. A kept permission counts only for its own owners or repositories, its Auto and its task, never when somebody else gave it, and
the label of a tapped one is no word of theirs.

**Then the facts** (`settle` in `ask-door.ts`, one function for a task's question and the partner's): sent back on one matter too often: "waiting" and "elsewhere"
twice, "asked" once, then the person sees it; a smaller part only where Ducter takes the step; a repository they can write to; at most six steps
on one hand-over in ten minutes; ready only for the task's own draft, with another task's review of the present commit and no hold label (without one the task hears so once,
then it is a card); no step of Ducter's once the report's time is up, since the agent may have given up on the answer.

**No way round to save a tap.** Six small ones were taken out on 2026-12-29: a card that didn't name the pull request
counting as open for it, another agent's words excused by a matching number, a Go reaching what its card didn't
name, a Go answering a later question, a hand-over standing in for words that settled nothing, a reply to one
question handing over the work. Together they had spared 7 of 207 (research/339 §6).

**Never read, always the card:** a payment, a sign-in, a key, a form, a device, a picture, an Auto's own
stop, what any agent brings over Bridge (the person's own too) or a teammate asks for, and everything in the right column.

**Still true?** One function (`still-true.ts`) says whether what was read still holds, from the moment the
reading began. It is asked right before every step Ducter takes (each new try of one too), and once more for every question of
the report before any of its answers goes to the task. The switch, "ask me first", the earlier card, a permission taken back, any
new line, tap or stop of theirs whatever it is about, the task ended or dropped: any of them makes the old
reading worthless, and it is a card. An Auto's ready permission (D1120) asks the same function. The read is the last
thing a report waits for, so nothing comes between its answer and the task.

**Whose words:** one reading for all of them (`person-lines.ts`, `ownWordsOf`): a message, a goal, a brief, a typed answer,
words to a task, a kept permission. What somebody else says to a partner of theirs (D967) is in none. That is a fact about when it was typed: who talks to a
partner is kept in the Log (`partner_talks`), so removing or changing the partner later changes nothing, and where it can't be known the words aren't theirs. A conversation
brought in from another app was not said to Ducter and has no true time: it never lets anything go, though a hold in this task's own still holds. The Auto gate (D1221) asks the same function. Only what the person typed stands as their words. What it was about, a card's or a task's
text, has a line of its own, on one line, with every tag neutralised. The stand-in's prompt and the next
step's hold to the same.

**One time for a report:** its questions are read together within 20 s, 5 s under the shortest wait any
agent gives a tool call (`MCP_CALL_WAIT`). Out of time, the rest are cards. If Ducter stops while one is read, the
task is told after the start that nobody has its question (`ask_reading`), so it asks again: whatever it was at, unless it is over, and marked as told only once it was. An agent that gave up on the
call because a step took long gets its answer as a message too.

**Nothing stalls, nothing is lost:** a question kept from the person always gives the task words to go on
by, and a report whose questions were all kept back stays in the Log with its summary and evidence. The
task's next report the person sees carries one line, **没停下来问你就定了：… / Decided without stopping to
ask you: …**, which they can answer ("yes, but keep it unmerged").

**The record is what happened:** a step Ducter took is written down once, on the words it stood on, and the task
hears the same: no tap is claimed that nobody made. It is written the moment it is taken, before anything else of the report is read, and what is about to be tried is
written just before (`ask_reading.taking`): after a stop the task hears what was done, or that nobody knows whether it went, and isn't led to do it again. A step a task was only told it may take is never told on as done. Their no is
nobody's next step, and a question kept back counts in the next step's reading (D1214) only for the same act on the same pull request: a no to a new title never ends the wait for a merge.
What this read found to be the person's is answered by nobody else, the partner's own questions and after a restart too.

Each read is one `ask_read` in the Log: what came of it, why, the acts, the words it stands on. It
replaces three: the silent goal check (removed, with its trial file), the stand-in's own session on every
question read here, and the second look at a repeat. D1120's per-Auto ready permission still goes first.

## Work that came through someone else's words

D780 keeps a task that carries outside words from pushing by itself, and no standing go reaches it. The mark
stays, the words stay data, and the task's own `git push` is still refused. Ducter takes the covered steps
for it only when the person's own words or their own Go are tied to it by record. An outsider's request
with no such Go asks every time.

## What the person sees

- **No card, and nothing at the time.** **Done for you** lists the step, with **你交代过：「…」 / You handed this over: “…”**, **你之前说过行 / You said Go to it before**, **你上次就是这么答的 / Your own answer when asked before** or **做法它自己定的 / Its own choice of method**, and how to take it back: **要改回：… / To undo: …**, or **不合适就说一声，照你说的改 / Not what you wanted? Say so and it gets changed**.
- **Settings › Partner:** a switch, **在你交代的事里直接做 / Goes ahead inside what you handed over**.
- **"先问我" / "ask me first"**, about one task or everything, holds at once and stays until taken back. It
  also stops every kept permission it covers, an Auto's kept mark-ready, the stand-in, and a card whose Go
  would go by itself (its countdown is taken off, and it waits). Only the person ends it, never a task's state. It
  doesn't stop the pushes an Auto's own file allows, nor a phone their own words lent (D1189). It stands under **先问你 / Asks you first**: **先问我，放行过的也不例外 / Ask me
  first, even about what I let go**.

## What it can still get wrong

- A reply that would have been "yes, and also…" is not given beforehand when nothing is asked (2 of the 42 replies in the replay); it can only be said to the one line in the next report, after the step.
- A limit only the asker knows of, and doesn't mention, can't be seen.
- The partner's question in plain prose, outside `ask`, isn't read.
- A second partner in a home from before this version: who talked to it then isn't on record, so what was typed there lets nothing go and costs extra cards until newer words are there.
- `next-step`'s own cards about a stalled Auto are made elsewhere and aren't read either.

*Tradeoff:* a wrong pass puts a branch, a pull request or a comment in front of the team before the person
saw it. *Alternative not taken:* a longer list of kinds to always allow; it can't tell work the person
handed over from work they didn't.
