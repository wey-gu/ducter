# The Tasks page: one card for each thing you asked for

**Status: agreed 2026-12-31 (D1263). Built: the phone's page, an opened thing and the wide page (4b; from 1600 the conversation beside the thing is not). Not yet: the leaks (4d),
the Mac, and 单独放 (the home answers it; no client offers it yet).** Numbers come from one real home, read only, and from a made-up board; no name or text
of the real home is in this file. Pictures: `.shots/tasks-page/` (the design's rounds), `.shots/things-page/` (the build).

## 1. Who opens it, and what for

| Who | Before | After | How it starts |
|---|---|---|---|
| The author, thirty open tasks | "I can't tell which is which" | Nine or ten things, each one they remember asking for | It is simply how the page looks after an update |
| A friend on day three, sixteen tasks, no groups, no Autos | Rows they never asked for: 复审, 实测, "PR #12" | The nine things they said, in their own kind of words | Nothing to learn or set up |
| Somebody with five errands | Five rows | The same five rows | Nothing changes for them |

They come with one of three questions. In **two seconds**: does anything need me? In **ten**: which things are under way,
and where is the one I'm thinking of? **Only after opening**: who does it, how many tasks, reviews, branches, checks.

The page today answers the third question first. Its unit is a session, and most sessions were opened by Ducter.

## 2. What was measured

**One real home.** On the day of the snapshot 28 open tasks (rounds and Ready checks aside) belong to 9 things by
records alone, 11 once the wrong joins below are taken apart. Over fourteen days, at two moments a day, the median is 10
open tasks and 3 things.

**What joins them.** 77 different tasks were open at those moments; 63 have a recorded link to another task or an Auto.
Read one by one against their titles:

| | Joins |
|---|---|
| Right | 58 |
| Plainly wrong: a separate piece of work opened from a review or a round | 3 |
| Half wrong: one task holding two subjects | 2 |

All five carry an owner mark (`task_owner`), as do 27 of the 63. Splitting every owned task off instead gives 19 things
on the snapshot, not 11, so the mark alone is no rule; it only says where to look. One reader (an agent) judged the
joins, from titles. The author's own reading may differ.

**What code can prove:** `checks` (this reviews that), a hand-off's giver and taker, an Auto's round, `replaces`, a task
opened for an Auto. **What it can't:** whether an owned task still belongs to the thing it came from; which things are
about one subject; a name in the person's words. `role` with `read: true` stays out: it takes real works for reviews.

**A subject by a small model.** Asked for subjects over the card names (Haiku, four tries each), it named the whole
product and put seven of nine things under it. Told that a name covering nearly everything tells nothing apart, it gave
the same useful pair four times of four on the real board, but split the made-up shop differently between tries.

## 3. The ways it could be

Scored by the author of this note, 0 to 3, except where §7 has a measurement.

| | Way | Needs me? (2 s) | How many, which (10 s) | Wrong join hurts | Nothing to learn | Sum |
|---|---|---|---|---|---|---|
| A | Today's page with only the fixes: headings stay, no red where nothing is asked, no equal names | 3 | 1 | 3 | 1 | 8 |
| **B** | **One card for each thing, by state** | 3 | 3 | 2 | 3 | **11** |
| C | B, with things about one subject under its name | 3 | 2 | 1 | 2 | 8 |
| D | The conversation's order: your sentences, each with what came of it | 1 | 2 | 2 | 3 | 8 |
| E | Only what needs you and what changed since you looked; the rest behind one line | 3 | 0 | 3 | 2 | 8 |

A leaves the friend with sixteen rows. D reads well and hides the one thing that needs you in the middle. E is the
conversation's job already. C is B plus a layer, so B can ship first and C can be added.

## 4. The rules

1. **A card is something the person asked for**, or one Auto. A task Ducter opened to do, review, test or finish it is
   never a card and never counted.
2. **A task belongs to the work that caused it**, by record, in this order: what it `checks`; the task that handed it over;
   the task it `replaces`; the Auto whose round it is, or which took it. Followed to the top. No link: its own card.
3. **A join that could hide something the person asked for is looked at, and unsure means its own card** (§4f). The answer
   is kept, and it only draws the page; it decides nothing else.
4. **A hand-off to an Auto stays with its giver** when the giver is a thing of the person's. It is the Auto's only when an
   Auto's own round gave it. This refines "an Auto is one card": else a review of your work leaves your card.
5. **An Auto is one card** with its lantern and one line (没有要你管的). At rest, no card.
6. **A task that needs the person raises its card** (§4a), with the question and, where it can be undone, its suggested
   answer as a button (D1152). One question is shown; more are counted.
7. **A joined task never hides a question, and never makes a card look finished.** Work done with a review open is still
   under way: 做好了，还在检查。
8. **Numbers count cards**: the head, the sidebar and the badges, from one function in core.
9. **Order is by what it asks of the person (§4a), then newest first, and holds while the page is open.** A card that finishes stays in its place
   until the page is left (D1234). A card is never joined to another while someone is looking.
10. **Undo.** In the opened card a task has 单独放 / Show on its own. That is kept, and rules 2 and 3 never join it again.

### A failure is said with what happens next
Readers took 检查没过 / Checks failed alone for "something is wrong", 12 of 12. With 正在改 / being fixed after it, 12 of 12
read it as under way. Leaving the failure out did worse (3 of 12, and the count went wrong). So:

| What is true | The card says | Colour |
|---|---|---|
| A check failed and a task is on it | 检查没全过，正在改 / Some checks failed; being fixed | quiet |
| A check failed and nobody is on it | 检查没全过，还没人在改 / Some checks failed; nobody is on it yet | quiet, and D1214's next step owns it |
| It can't go on without the person | raised, with the question | needs-you |

"Being fixed" is said only when a task is at work on it. Job names (which check) are in the opened card.

### The card
Mark, name, one sentence. **The sentence is never empty**: a card with only 正在做 in its mark left 12 of 12 readers unable
to say how it was. 刚开始，还没有消息。/ Just started. is said only in its first minutes and never beside a failed check;
later, with nothing reported, 在做，还没有新消息。/ At work; nothing new yet. A moving card's sentence says what is being done
now: 已经有 32 款的价格，还差一家 was read as stopped by 2 to 5 of 8.

**"3 tasks" is gone.** It is Ducter's number. Work done and still being checked says 做好了，还在检查; otherwise nothing.

### Every state

| State | Weight (§4a) | Sentence |
|---|---|---|
| Just opened | moving | 刚开始，还没有消息。/ Just started. |
| At work | moving | its last news, or 在做，还没有新消息。 |
| Waiting | waiting | 等{what} or {when} 接着做. Never 下一轮接着看. With neither recorded: 没记下在等什么 |
| Done, a review or test open | moving | 做好了，还在检查。/ Done; being checked. |
| Asks | needs you | the question |
| Stopped, nobody on it | stuck | what happened, and the tap that goes on |
| Failed | stuck while it can be tried again | what happened |
| Done | 今天做完, then Past tasks | what came of it |
| One task | any | the same card, no count, and a press opens the task |
| Big work with a list (D1240) | any | 做好 10 样，还剩 18 样 |
| Empty, first day | the page | today's empty page, unchanged |
| Offline, or an older home | the page | today's rows: the client never guesses links |

### The author who wants the sessions
Pressing a card opens the thing (§4c); each check and test is one press away there. Find finds a review by its own name,
said with the thing it is part of. Nothing is only reachable through the card.

## 4a. Weight, and the person's own headings
**Weight is the material, not a label.** Four states, told apart by what the row is made of:

| | Drawn as | Order |
|---|---|---|
| Needs you | a raised clay card: the question large, the suggested answer as its button | 1 |
| Stuck, nobody on it | a row on the white sheet, a still square, the tap that goes on | 2 |
| Moving | a row on the white sheet, the only mark that breathes | 3 |
| Waiting for something named | one line on the bare paper: name, and what it waits for | 4 |

Done today is the same bare line with a green tick, under 今天做完, last.

**The only other headings are the ones the person made.** Their named group is a heading with its things under it. The
state headings go: material and order say it, and two kinds of heading on one page is what tore a subject in two.
- **A subject stands whole, in one place.** Inside it the four weights apply. A thing in it that needs the person is its
  first card, and the subject moves to where that card puts it: after things that need the person and are in no subject,
  before everything else. Nothing is said twice and nothing leaves its heading.
- **Two subjects that both need the person:** the upper one folds its waiting lines into one (还有 5 个在等), so the second
  question is not pushed off the screen.
- 其他 / Other appears only when there is a subject. A subject of one thing keeps its heading; with none open it goes from
  this page and comes back with the next.
- **What this costs:** a subject changes place when it starts to need the person. While the page is open nothing moves.

**A later sibling joins by itself.** When the person asks for something and has made headings, a small model is asked once
whether it is one more part of the same subject. It says what each is about before it answers. It is asked twice, and only
two equal answers file it; the row then carries D966's quiet line with 撤销 / Undo for 12 hours. It never makes, names or
empties a heading. Tried on 17 cases, five answers each: 4 wrong joins of 85 and 6 missed; every wrong join was undecided
between tries, which is what asking twice is for (that rule itself was not run). The first wording had 10 wrong of 85, one of them 5 of 5.

## 4b. The wide page
Today the sidebar and the page hold the same names, and one question is said five times. Three ways, at 1000, 1280 and in
the Mac's frame:

| | Way | For | Against |
|---|---|---|---|
| **A** | **The list once, as the sidebar; beside it the thing that is open** | One list, always there. Sitting down lands on the question, or on the thing last open. Answering, reading and talking happen in the same place | Closest to a mail app; the calmest screen it is not |
| B | A sidebar of names; the page says what needs you and what changed | The best morning page | The names are still there twice, and after the first look it is empty |
| C | The page alone, in two columns | The calmest; read best | Every look inside loses the list; it is a wall to walk back to |

**A.** The phone and the wide screen are then one design: the list, and the thing. With nothing open the pane holds the
conversation with the partner; the partner and its sentence at the top of the list are the door to it. A row whose question
is open beside it says only 等你定一处. This retires the separate wide 全部任务 page, not the list.

**Controls: none at a glance** but Find and ＋. By project, compact, filter and view are four answers to a list that was too
long. They move behind Find (which narrows the list in place) and the list's own menu. At nine things nobody needs them;
Compact stays for somebody who wants every session.

### The whole window, as it would ship
Drawn with the lights at 1000, 1280 and full screen (1728), in both themes, zh and en. The sidebar is 328 at every width.

| Today | Now | Presses |
|---|---|---|
| The conversation, beside the page | The pane when nothing is open. With a thing open, the partner's own field 跟 Ducter 说… stands at the top of the list; from about 1600 the conversation stands beside the thing | 0 or 1 |
| 设备, 小应用, 设置 (top right) | Unmoved, on every pane. The 任务 mark goes: the list is always there | 1 |
| 更新 / Update, only when something waits | Unmoved, before the three marks | 1 |
| Auto in the sidebar | The foot of the list. An Auto that asks is a card in the list | 1 |
| 做过的事, 替你做过的 | The foot of the list, unmoved | 1 |
| Pins, a section of their own | A pinned thing leads its place in the list and wears a small pin, so it is listed once. A pinned thing at rest keeps a bare line | 1 |
| The second partner | Its figure at the right of the first one's line, with its own count when it needs you | 1 |
| ＋新建 and ＋待办 | One ＋: a new task, or a to-do | 1 or 2 |
| 待办 | Its own heading, last, only when there are any (not drawn) | 0 |
| 按状态, 按项目, 紧凑, 筛选, 视图 | The list's own menu, and Find | 2 |
| Side by side (D1154) | The opened thing's ⋯, ⌘\ and a drag, as now (not drawn) | 2 |

**What the first drawing got wrong.** The partner at the top of the list was meant to be the door to the conversation. With a
thing open, 0 of 8 readers pressed it to talk to Ducter: all 8 typed in the thing's own box, 直接跟它说…, which never says who
它 is. Now that box says 说说首页改版…, and Ducter's field is always in sight: 24 of 24 found each. The other seven places
were found by 16 of 16. The phone keeps today's way: 对话 at the top left.

**As built.** What asks is answered in the pane, so its row in the list has no buttons. A thing opens alone even when its
heading has a side-by-side: that opens from a button on the heading, or a thing would open among twelve tabs. A right-click
on a row pins, groups, puts beside and puts down. To-dos stand under their heading at the foot once there is one; ＋ makes
the first. Not yet: a heading's own menu (rename, ungroup) in this list, and the conversation beside a thing from 1600.

On a phone and at 744 it is one column. The devices, apps and settings are reached from the conversation, as now.

## 4c. The thing, opened
Its name; where it stands, in one sentence; the question if there is one; then its story: the person's own words, and what
came of each, with the files. A box at the bottom talks to it (D1194: whoever does the work answers).

**Its parts are sentences, never rows.** The first drawing listed the maker, three reviews and a test with the list's own
marks. Shown it, 7 of 7 readers named a part as another thing under way, and 6 of 7 as what needs the person: "which is
which" came straight back. Now the maker is not listed at all, since it *is* the thing, and the checks read 改动、图片、结账各检查了一遍，
找到 1 处，修好了。, each sentence a press from its own session. An Auto opens the same way: its lantern, what it looked at
today and when next, the story by day, and 顺带在做的 / Also doing (8 of 8 readers chose it over three others; the
first wording, 因为它开始做的, was the worst for 8 of 8).

**Nothing is said twice.** The sentence under the name is where it stands now; the story ends with what came before it, never
with the same sentence. **A question is at most three lines, the ask first**, then what cannot be undone. The agent's full
words stand under it when opened. A short form that drops where something goes, who sees it or what it costs is refused, and
the full words are shown, cut at three lines. **What goes out or can't be undone** is asked short on the card, but its yes
ends in … and opens the thing, where the full words stand over the button (D1154): nobody publishes on a sentence a model picked.

**As built.** 看每一步 / See every step, under the story, opens the whole transcript there. No row of tabs over an opened
thing; ‹ goes to 任务, or to the conversation it was opened from; a part opened from its thing goes back to the thing. A
review has no button that merges: that is the thing's.

## 4d. The same unit everywhere
Where a review, a test or a session still stands as if it were a thing (origin/main at 41c24bdb8, read, not all driven):

| Where | File | Now | Should |
|---|---|---|---|
| Phone: the tabs over the page | `apps/web/src/desk.tsx` (`tabName`, `Tab`) | any session, by its own name | the thing; an opened check is inside it |
| ⌘K | `apps/web/src/palette.tsx` (`liveRow`, `pastRow`) | every session a row, with a role word | the thing first; a check says whose it is |
| Beside: add a task | `apps/web/src/desk.tsx` (`desk-found`) | every session | the things |
| The app and Dock badge | `apps/web/src/onhand.tsx` (`needsYouItems`), Mac `tray.go` (`stateCounts`) | sessions | things |
| A finished notice | `packages/core/src/push.ts` (`doneMessage`, `doneMany`) | a session's title | the thing, once, when the thing is done; a finished check says nothing |
| A question's notice | `packages/core/src/push.ts` | the asking session's title | the thing's name |
| The sidebar | web `sidebar.tsx`, Mac `sidebar.go` | sessions, folded by role | the list itself (4b) |
| The menu bar | Mac `tray.go` | 2 个在做 counts sessions | things |
| Agreed, and results | web `work.tsx`, `task-result.tsx`; Mac `agreed.go`, `taskresult.go` | the session's name | the thing's |

One function in core answers "which thing is this", and each of these asks it.

## 4e. Coming back, and how it feels
**Coming back.** One muted line under the head sentence: 昨晚到现在，做完了 2 个，优惠码找到了原因。 The rows that changed
have their sentence in full ink, the others in muted ink. Nothing to clear: it is counted from the last time this person had
the page in front of them on any device, and eases back to muted once they have looked. No badge, no dot, no page.

**Feeling.** The partner stands on top in the pose that is true (a flag, reading, a book closed with a smile), so the page
opens with a face and a sentence. Only what moves breathes. When a thing finishes while they watch, its mark presses down
into the green tick on `Bouncy`, the row settles to the paper and into 今天做完. When the last one finishes the partner says
so: 今天的都做完了。

Drawn as five frames: at 0 ms the breathing mark; 70 ms the row presses in and the mark becomes a small green tick; 320 ms the tick
overshoots, the partner closes its book and says which one is done; 560 ms the row leaves the sheet; 900 ms it is a line under
今天做完. This is the one time a row moves by itself while the page is open, and only when nothing is pressed or typed.
Reduce Motion: the first frame, then the last.

## 4f. When a join hides something the person asked for
The worst mistake on this page. On a real home the first drawing had two such things a press deep, and off the list.

**All 27 owned joins of two weeks were read, and 8 hand-offs between tasks.** By title and words, 10 were things of the
person's own and 25 were parts. Scored as (hidden, cards too many):

| Rule | Two weeks | Open now |
|---|---|---|
| No look | 10, 0 | 5, 0 |
| D1259's record: the person wrote there, or it was retitled | 3, 11 | 3, 4 |
| A small model asked twice, stays only if both say part | 1, 15 | 1, 5 |
| **The rule below** | **0, 12** | **0, 5** |

1. The task it opens again (`replaces`): always the same thing.
2. Opened to check the work: a part. If it was given another title since, ask the model.
3. Under an Auto: its own when the partner opened it from the person's own sentence (the ask's record names the task, or the
   goal it serves starts there), or when it was retitled and the model says so. The model alone is not used here: it does not
   know that an Auto handles many changes, and called nearly all of them things.
4. Handed over by a thing of the person's: its own when the record above says so, else ask the model.
5. "Ask the model" is two askings. It stays a part only when both say part.

**How far to trust it.** The rule was shaped on these 35 joins, and one reader labelled them, so 0 is the best it can look. Of
510 other joins, the goal test touched three, all plain checks, which the rule leaves alone; the 13 that were not
reviews were read, and one closed follow-up is arguable. A second home is owed before it is called safe. **On the open
board it costs five more waiting lines.** They are real work the person can place, at one line each.

**Where this and D1259 (`ducter/task-things`) differ:**

| | D1259 | Here |
|---|---|---|
| An Auto was handed work from the person's own sentence | Stays in the Auto's card | Its own card. Two of its three hidden ones |
| The goal a task serves starts at the person's words | Not read | Read, only under an Auto. The third |
| Owned, and the person wrote to it | Its own | Says nothing by itself: people write to parts too |
| Retitled after it became theirs | Its own | The model is asked |
| Reads words | Never | Two short calls for a doubtful join, once |
| Names | The main task's title | §6 |

D1259 is the right floor, and can ship under this: when the model cannot answer, its two tests stand in.

## 4g. What a wait waits for
On one real board 14 of 29 waiting tasks said only that the next round would look again. All 14 are `blocked` (11 parked, 3
warm); 13 carry a time to come back, one carries nothing. In all 14 **the last report does name what is awaited**, so the
fact is lost between the report and the record, not missing.

- **For core.** When a task goes to `blocked`, record what it waits for in at most 12 characters, beside the time: something
  that happens (上游修复合入, 作者推新提交), never a tool or a number. A small model read the same thing from the report
  three times out of three for 12 of the 14.
- **A wait on the person is not a wait.** One of the 14 says it waits for the person to decide, and no question was ever
  asked. The page must not say 等你 in grey: core asks it, or it stays unsaid. This is the most useful thing the reading found.
- Shown: 等{what}; with only a time, {time} 接着做.

## 5. Against the hard cases

| Case | What happens |
|---|---|
| Wrongly joined | The likeliest harm: a thing hidden in another's card. Rule 3 first, 单独放 after. A question still surfaces by rule 7 |
| A long tail of one-offs | Each is a card, as today; finished ones leave by the day |
| A hand-off list in one message ("finish these two") | Two things, one each: a shared goal alone doesn't join them |
| Two subjects in one task | One card. It can't be split by drawing; its name says the first subject. Open |
| 60 things in two weeks | The home above opened 487 tasks in fourteen days, 74 things by records; at most 11 stood open at once |
| First day | One card for one sentence |
| More than about ten cards | Not measured; then way C may earn its place |

## 6. Names
A card wears its main task's name, never a review's. The name comes from the person's own sentence; where they gave only a
number, or Ducter opened the work, from what the change does (its pull request's title, its report). Code refuses a number
or "PR" as a name, and two alike; asked once more, then the title stands. **Made once and kept.**

An eval kept on the design branch (`ducter/tasks-page`), Haiku, three tries each, judged by a reader not told which way made the names:

| | A stranger can tell | Vague | Wrong | No name | Has a number | Changed between tries |
|---|---|---|---|---|---|---|
| Made-up homes, today's call | 86 of 144 | 57 | 1 | 0 | 21 | 33 of 48 |
| Made-up homes, this call | **131 of 144** | 9 | 1 | 3 | 0 | 37 of 48 |
| The real home, today's call | 76 of 99 | 23 | 0 | 0 | 20 | 21 of 33 |
| The real home, this call | **93 of 99** | 1 | 0 | 5 | 0 | 28 of 33 |

Within the made-up homes, work Ducter opened itself went from 3 of 24 to 18.

**What got worse.** Names change more between tries, so a name may never be made again for tidiness. Given the latest report
too, one broad effort was named after its newest small fix, and the judge let it pass: a long piece of work must be named from
the sentence, with the report used only where the sentence says nothing. That split is not tried yet.

**A name they have seen stays.** The new way of naming helps a stranger and loses the owner: on a real board of 17 cards, given
the 15 old names that were not doubles, readers found 3 of 15 in the list with every card renamed. So:
- A name is replaced only when it is a bare number, a repository, or the same as another open card's. Once, and never again.
- With that rule 10 of 17 kept their names, and readers found 10 of 15. The other five were numbers.
- Find answers to every name a thing has had, and says which it was: 以前叫 {old}.
- New work gets the new way of naming from its first minute, so there is nothing to replace later.
- One card kept a number, because nothing better came back for it. A number is worse than a wait for a name.

## 7. The readers
Fresh Haiku readers got the page's text at 390 px and the same questions, twelve for each page. The present page got its
head sentence corrected by hand (in the demo it said nothing needs you above a row that did). They read text, not the picture,
and they are models: this ranks the pages, it does not say how people do.

| | Present page | B, cards | C, cards under subjects |
|---|---|---|---|
| *Made-up friend, 16 tasks, 9 things* | | | |
| How many are unfinished (7) | 1 of 12 right | 12 of 12 | 12 of 12 |
| Does anything need you | 12 of 12 | 12 of 12 | 12 of 12 |
| Which row is about X (9 things) | 93 of 108 | 108 of 108 | 108 of 108 |
| Where is X now | 91 of 108 | 108 of 108 | 108 of 108 |
| *The real board, 28 tasks* | | | |
| How many are unfinished (8 to 11) | 5 of 12 | 10 of 12 | 9 of 12 |
| Does anything need you | 12 of 12 | 12 of 12 | 12 of 12 |
| Which row is about X (7 things) | 72 of 84 | 80 of 84 | 80 of 84 |
| Where is X now | 50 of 84 | 80 of 84 | 81 of 84 |

Three cautions. The right answers were set by the same grouping the cards use, so the count favours them. The failure words
and the never-empty sentence were changed after an earlier round with these same questions. And on both boards the present
page folds one of the things asked about behind 还有 n 个, which is its real behaviour and costs it a row each time.

Without the head sentence (an earlier round) the count held: 0 of 12 on the present page, 12 of 12 with cards. So the cards carry it, not
a number that can be copied.

**Round 2, the picture itself** (made-up board, eight Haiku readers a screen, asked for lists of names; the row counts only if
the whole list is right). The two boards differ in which thing asks, so compare down a column with care:

| Screen | What needs you | What is moving now | What is stuck | How many unfinished (7) | Clutter, 1 to 5 |
|---|---|---|---|---|---|
| Today, phone | 8 | 0 | 8 | 0 (said 13 or 14) | 2.8 |
| Today, 1280 | 8 | 0 | 2 | 0 (said 13 or 14) | 3.1 |
| Round 1, cards by state, phone | 8 | 8 | 8 | 8 | 2.0 |
| Round 2, phone | 8 | 8 | 8 | 8 | 2.0 |
| A, 1280 | 8 | 6 | 8 | 8 | 2.6 |
| A, Mac frame, dark | 8 | 3 | 8 | 8 | 2.9 |
| B, 1280 | 8 | 6 | 8 | 8 | 2.0 |
| C, 1280 | 8 | 8 | 8 | 8 | 1.9 |

A is not the calmest, and in the dark its moving mark is too weak or its sentence too vague: 5 of 8 left one moving thing out or
added one. Round 1's readers did as well on the phone, so the new weights are not shown to be clearer there; they are shorter
and keep the person's headings.

**Round 3, the picture again** (eight a screen, the same questions). A stronger ring, and a sentence that says what is being done
now (正在查最后一家), closed the gap in the dark:

| Screen | Needs you | Moving | Stuck | Unfinished (7) | Clutter |
|---|---|---|---|---|---|
| Phone, light | 8 | 8 | 8 | 8 | 2.1 |
| Phone, dark | 8 | 8 | 8 | 8 | 2.3 |
| Mac 1280, light | 8 | 8 | 8 | 8 | 2.1 |
| Mac 1280, English | 8 | 8 | 8 | 8 | 2.3 |
| Full screen with the conversation, dark | 8 | 7 | 8 | 7 | 3.0 |

Full screen reads busiest. The partner's field and the thing's named box came after these counts.

## 8. What it changes

| Decision | Change |
|---|---|
| D1137 "a task at work always has a row" | On this page its card stands for it. Compact and Find keep the row |
| D966 the sidebar beside a separate board; D1152's state sections | On a wide screen the list is the sidebar and the board page goes (4b); the state headings go (4a) |
| D966 filed by the partner | Kept, but asked for every new thing rather than left to the partner to remember |
| D1122, D1028 你交代的 / You asked, then each Auto's tasks | Gone: every card is what you asked for, except the Auto cards |
| D1234 at work is never folded | Kept for cards |
| D1152 one row, one budget | Kept; the CI facts become the one next-step fact |
| D1245 a group is whole | A group of the person's is a heading over cards (D1257). The partner's group of one work's parts is that work's card |
| D1240 big work has one row | The same rule, now for all work |
| D1193, D1154, D1226 | Stand. No project object, no new noun, no switch |

**Groups and pins.** Nothing is moved or deleted. A named or hand-made group keeps its heading and holds its cards (4a). The
partner's unnamed groups become one card when their tasks share a root, else stay. A pinned task stays pinned as itself; a
pinned review is still a review. Going back a version shows today's page: links are only added.

## 9. Building it
Each step ships by itself and is worth having alone.

1. **Say what happens next.** The failure words, no red where nothing is asked, never an empty sentence. All clients.
2. **Core names each task's card** (`card.root`, by rules 1, 2 and 4) with a fixture of made-up homes. Nothing drawn.
   Run on real homes, and the joins read again. **With it §4f's look: no card is drawn while a known join hides something.**
   With it too, the wait's own words (§4g) and the names (§6).
3. **The phone and web draw cards**, the counts with them. Then the Mac and its sidebar.
4. **单独放 / Show on its own.**
5. **Names from the person's sentence** for new work, once the long-effort case in §6 passes.
6. **Weights and the person's headings (4a)**, with the sibling question.
7. **The wide page (4b) and the opened thing (4c)**, together; then notices, ⌘K, tabs and badges (4d).

## 10. Unproven
- No person has read these pages yet. The author and the new friend should, before step 3.
- The rule in §4f was shaped and scored on one home, by one reader.
- The Mac window is a web drawing with its lights and proportions, not the Mac's own views.
- Not drawn in the design: two subjects that both ask. To-dos keep their own heading at the foot; side by side stays in an opened
  task on a wide screen; the menu and a very long list are in the build.
- A list of many waits is still long: the real board has 12 waiting lines. They are quiet and each says why, but it scrolls at 900.
- The short question is a model's. On four questions, four tries each, nothing that changes the
  answer was lost, but an English one came back in Chinese once. Until code checks it, show the agent's own words.
- The first page of this round's story for a real thing uses the lines Ducter recorded of the request, not always the person's
  exact words.
