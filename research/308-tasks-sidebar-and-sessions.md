# 308 · The Tasks sidebar and the opened task, for someone who lives in them

> 2026-12-10. Public. Evidence for D966. The author, on the Mac app at about
> 1400: 「我们的任务栏左边能做到非常好用，允许 pin/todo 还能创建 section 么？我发现我现在这项目机制很乱，
> 用不起来，你能好好反思一下我们这里深入 tasks/sessions 时候的 ux/ui 设计么需要大大优化」.
> Reference products are described as concepts only (their notes stay in `research/private/`, 61
> and 245). Tags: **VERIFIED** read or run by me this session · **DOCUMENTED** a product's own notes ·
> **INFERRED** my reading. Raters are LLM proxies (claude haiku), no humans.

## 1. What the author saw, and what it is

Two screenshots (2026-12-10), the opened task and the overview, reproduced headless on the Mac's
own views from a fixture with the author's shape (`.shots/task-sidebar/before-*.png`; the fixture
is `apps/desktop/internal/views/tasksidebar_before_shots_test.go`, kept out of the commit).

| What he saw | What it is (VERIFIED in code unless marked) |
|---|---|
| The opened task's left list: 全部, 等结果 (2), 今天做完 (34), flooded by 「12 月 7 日 11:51 的 nowledge-c…」 rows | The rail beside an opened task (D244) is the board's state sections drawn narrow (`onhandrail.go` → `onHandList` with `room == "rail"`). The board folds an Auto's tasks under its sheet (D511), but that fold is gated `!rail` on the Mac (`onhandlist.go`, `keepsOn && !rail`) and on the web (`onhand.tsx`, `rail \|\| q … ? []`). So beside an opened task every round of a fresh-run Auto is a row. D542 chose "a Keep in rounds stands in the rail as its round's task" when an Auto had one task; an hourly Auto has 24 a day. |
| Titles like 「Siwei 在 #release：再发一…」 | A task opened from a chat door takes the message as its title (hel: 「Siwei（wey-gu 本人） 在 #release：再发一个 rc 一切 OK 就 GA 版本应该是 134 ，新…」). The partner's short title is never made for it. |
| Every row starting 「它说：…」, cut off | D661's fallback: until the cheap-model `gist` exists, the raw report is shown behind **它说：/ It said:**. On hel 1,119 `task_gist` events stand against 2,267 `report`s (VERIFIED, read-only), so about half the rows fall back. In a 300-wide rail the prefix eats a quarter of the line. |
| 「前面还有 179 步」, 运行/使用/读取 rows, 「跟 Antigravity 说…」 | The opened task is D152/D210's transcript: the steps in order, the older ones folded by count, the composer to the task's own agent (D585). No layer says the story (what was asked, what happened, where it stands) above the steps. |
| The overview's left: 全部 36, mem 7 (Hetzner Server +2), 不在项目里 29, + 添加文件夹 | The project column (D261, D654): one project per repository. Tasks with no folder stand under 不在项目里. |
| At its foot: Auto 5 个 ›, 做过的事 ›, 替你做过的 › | D702's places, three doors. |
| The middle: the partner's line, 筛选 / 概览 / 列表 / search, 等结果, Auto cards with cut meta lines | D467/D471's ledger and D702's toolbar. The Auto cards fold rounds correctly here; the cut lines are the Auto sheet's facts at 760. |
| The right: a peek, 它说, 最近几步 | D467's peek. |

**The real counts (hel, the w user's Log, read-only `mode=ro`, 2026-12-10 VERIFIED).** 331 tasks
opened since 2026-11-29; 50 on 12-09 alone. In the week from 12-03: 190 tasks, **181 with no
project**, 8 in `mem`, 1 in the website. 100 of those 190 are one Auto's hourly rounds
(「{date} {time}的nowledge-co 自动 PR 评审」), 8 and 8 more two daily Autos', 14 Auto readiness
checks (「“Mem release”准备好了吗」). 24 Autos exist, 5 on; their rounds: 1,197 (the PR
Babysitter), 179, 345, 208, 137 and on. Tasks ran on 5 computers (the home, Macbook Pro M3,
haswell, two worker ids). So:

- **Projects explain 5% of his work.** The axis the left column offers is the wrong axis for 95%
  of what he does: Autos, errands from Slack, research, release checks.
- **An Auto's rounds are 60% of his tasks by count, and 0% of what he wants to look at.**
- **300 is not a future number.** He passed 300 tasks in twelve days.

## 2. Case by case: who breaks, where

| Moment | Heavy multi-agent developer | Consumer | Fresh user |
|---|---|---|---|
| Opens a task from the board | The list at the left changes shape: the board's project column becomes a state-sorted rail; the one he just clicked moved to another section by the time he looks; 22 Auto rounds stand between him and his three PR tasks | Sees the same flood if she has a daily routine (7 a week) | One row, fine |
| Wants "the release stuff" together | No way. Projects are repositories; the release work has no folder. Groups (D360) are the partner's, appear only on the board, never in the rail | "The Kyoto trip" spread over 5 rows in 不在项目里 | — |
| Wants one task always at hand (the release, a long research) | Pin exists for projects only; Past's star (D285) works only in Past | Same | — |
| Has an idea that isn't a task yet ("write the Wrapped launch copy") | Must start it now or keep it elsewhere; to-do sources (D341) read GitHub and Obsidian, not his own jot | Uses Apple Notes | — |
| Reads a row | Raw Slack text as title; 「它说：」 + a cut half-sentence; the round's date as its title | Same; "它" is whom? | Two lines of noise per row |
| Opens a task to see what happened | A run log: 179 folded steps, then tool rows. He reads the agent's last message and scrolls up to find what it was asked | Can't read a log | Can't |
| Looks at the left column at all | 「不在项目里 29」 says most of his work is misfiled | Feels she did something wrong (her tasks are "not in a project") | Three concepts on day one: 全部, 不在项目里, 添加文件夹 |
| Moves between overview and a task | Two different lefts: the project column, then the rail. Spatial memory resets each time | Same | — |

The core: **the left side has no stable owner.** On the overview it is a filter (projects); beside a
task it is the board again (states); neither is the person's.

## 3. Prior art (concepts only)

| Product | Concept that bears on this | DOCUMENTED / INFERRED |
|---|---|---|
| Conductor | Workspaces grouped by repository; later person-made sections and a Pinned section; manual order; GitHub state on the row | DOCUMENTED (changelogs 0.35, 0.85, 0.92; private/61) |
| Codex app | Tasks grouped by project, can be pinned; scheduled tasks are their own list with recent runs; a bell for what waits on you | DOCUMENTED (private/245) |
| Cursor / Claude Code desktop | Sidebar grouped by repository by default, switchable; automations as rows with their own run history; archive with undo | DOCUMENTED / INFERRED (private/239, 245) |
| T3 Code | Pinned, then active in a manual, server-kept order activity never reorders; a thread returns to the top only when it comes back to you; working rows recede; settle after 7 quiet days | VERIFIED in its source (private/61) |
| Linear | A stable sidebar of favourites, teams and saved views; the work list's grouping is a display choice, separate from the sidebar; Inbox apart from My Issues | DOCUMENTED |
| Things | Today / Upcoming / Anytime / Someday as time, Areas and Projects as the person's own structure; a to-do is a line you jot; the Inbox is where unsorted lines land | DOCUMENTED |
| Slack | Person-made sidebar sections by drag, each with its own sort, collapsible; Starred on top; unreads bold, not moved | DOCUMENTED |
| Arc | Pinned tabs that stay; Today tabs that archive themselves after a quiet day | DOCUMENTED |

**What they agree on (INFERRED).** (1) The sidebar is the person's map and stays still: pinned on top,
then the person's own sections, then the automatic ones; state is shown by a mark on the row, never
by moving the row to another section. (2) Recurring work is one row with its runs inside it
(Codex, Cursor, Devin's schedules). (3) Attention lives in a separate place (Linear's Inbox, Codex's
bell, another app's attention flyout) from the map. (4) The transient part cleans itself (Arc's Today,
T3's settle). (5) Sections are optional filing; nobody must file.

Where Ducter already leads: the attention ledger (D467/D471), one state derived in core (D661), Autos
with an end (D650), the partner that groups (D360). Where it lags: a stable map the person owns.

## 4. From first principles

**Two questions, two places.** "What needs me / what moved?" is attention; it changes every minute
and is the board's job (D467, unchanged). "Where is my stuff?" is a map; it must not move under the
pointer. Today the rail answers the first question in the second's place, so it moves.

**Should an Auto's rounds be tasks in the list?** No. A round is an Auto's heartbeat, not the
person's work. The Auto is the row: its lantern, its name, its last change or next round on the right;
a round that needs the person shows as the Auto's row in the needs-you ink (and in 待你处理, as
today). Opening a round from the Auto's page shows it as the one child row under its Auto, indented,
for as long as it is open. This also makes D542's rule general: a row opens what it names.

**Project vs folder vs section.** A *project* is a repository's identity (D654), automatic, never
filed; it stays, but as an automatic section under the person's own, and the column of projects
goes. A *folder* is a place on a computer; never a word in the sidebar (it already means the disk).
A *section* is the person's own named shelf. Research 133 rejected sections in favour of the
partner's groups; the author asking again three weeks later is the evidence that partner-made groups
do not answer the need: they live on the board only, dissolve when their parts end, and the person
cannot make one ahead of the work. The principle that "the person never has to file" holds; the
inference that the person therefore can't was wrong.

**One concept, not two.** A person's section and the partner's group are the same object: several
tasks the person thinks of as one thing. Unify them as **分组 / Group** (D360's word, its raters'
best): a group the person makes by name or by drag stays until removed and holds tasks side by side;
one the partner makes for a split request keeps D360's order. Either can be renamed, pinned or
folded; ungrouping always says the tasks stay. The partner may file a new task into the person's
group when the subject plainly matches (model judges; one quiet line, Undo).

**Is pin a per-person ordering?** Yes: pin is the person's, kept on the home (every device, every
partner, since attention aggregates per person), and its order is the person's drag. A pin holds any
row: a task, a group, an Auto, a project. A pinned task stays in the sidebar after it finishes,
until unpinned (that is the point: the long research, the release checklist). Past's star (D285)
says the same thing; fold it into pin so there is one mark.

**To-dos.** A **待办 / To-do** in the sidebar is a line the person jots that is not yet a task: an
empty ring, its words, and on hover **交给{name} / Hand to {name}**, which starts a task with the
line as its ask in the same place (the row turns into the task's row, no jump). It lives in a group
or in the loose list. D341's to-dos from GitHub and Obsidian stay in their summary card on the board;
one dragged into a group becomes a to-do there, still bound to its source. Ducter keeps the person's
own to-dos on the home; writing them back to a to-do app is a later, Go-gated step.

**Titles and the second line.** A row is one line by default: mark, title, time. A second line only
when it adds something the mark can't: what it asks (needs you), why it stopped, which round of an
Auto is open. Never 「它说：」: the agent's words belong to the opened task, and a row waits for the
gist rather than showing raw words. Titles are the partner's short subject, made for every task
including chat-door ones; the message's author and channel become a fact (**来自 Slack #release**),
never the title. An Auto's round is named by its time only inside its Auto.

**Scale to 300.** The sidebar holds what is on hand (open work, today's finished, pins, to-dos);
everything older is Past, found with ⌘K. With rounds folded, the author's 36 become 14 task rows and 5
Autos. A section shows its open rows, then today's finished receding, and folds past five finished
(**还有 n 个今天做完的**). Sections fold and remember it. Rows are drawn only in view (the Mac is
immediate-mode; the web uses `content-visibility`, the T3 lesson that a few hundred rows need no
virtual list).

**Order.** Inside a section, the person's drag order once they drag; until then, newest come-back
first (a row rises only when it comes back to the person: done, asks, fails), never by state. Pinned
never reorders by itself.

**Keyboard.** One focus walk over the sidebar: ↑↓ or j/k, ⏎ opens, → / ← unfold and fold a group,
⌥↑ / ⌥↓ move the row (the same as a drag), ⇧P pins, ⇧G puts in a group (a small picker with
**新建分组…**), ⇧T a new to-do in the focused group, ⌃⌘S shows or hides the sidebar (macOS's own Show Sidebar; ⌘\ already opens the next task beside), ⌘⇧] / ⌘⇧[ walk in
the sidebar's order (stable now), ⌘K finds anything. Listed in the one keys sheet (D702).

**The opened task: a story, then the log.** The person opens a task to learn three things: what was
asked, what happened, where it stands. The log answers the third only by its last lines and the first
only by scrolling to the top. A story layer from what the Log already holds (the ask, each
checkpoint and report, the person's own messages, the PR's moves) answers all three, each line a
sentence with its time; the steps fold under the stretch they belong to (**跑了 23 条命令，看了 9 个文件**)
and open in place. A heavy user who wants the raw log keeps it one press away (**每一步 / Every step**,
kept per device). Rounds of an Auto read as the Auto's page, never as a task's run log.

## 5. Names: the comprehension test (VERIFIED)

Method: `claude -p --model haiku --no-session-persistence --tools ""` from a scratch folder, 8 at a
time. Each rater was one of the three users in zh or en, shown the sidebar in words (a 置顶 head, a
named head marked with the candidate, its menu 重命名 / 删除这个{word}, three rows including a to-do
with **交给 Ducter**, **+ 新建{word}** and **+ {to-do word}** at the foot) and answered one JSON line.
48 runs. Results in §5.1 and §5.2.

### 5.1 The person's named shelf (30 runs, to-do word fixed as 待办)

| | Clear (1–5) | Jargon (5 = a concept to learn) | Would use | Named "delete removes the tasks" as the likely mistake |
|---|---|---|---|---|
| **A 分组 / Group** | 3.17 | 3.17 | 3.17 | **1 / 6** |
| B 分区 / Section | 3.17 | 3.00 | 3.17 | **4 / 6** |
| C 文件夹 / Folder | 3.50 | 3.50 | 3.00 | 2 / 6 |
| D 清单 / List | 3.17 | 2.83 | 3.17 | 1 / 6 |
| F 主题 / Topic | 3.00 | 3.17 | 3.33 | 1 / 6 |

The words barely separate on clarity (haiku proxies flatten; humans owed). Two things are clear:
**every rater, for every word, was unsure whether deleting the head deletes its tasks** (30 of 30
"unsure"), and 分区 / Section again drew the delete fear most (4 of 6, as in research 133's 7 of
12). 文件夹 reads clearest but collides with the folder a project is (D654). Decided: **分组 / Group**,
the word already in the glossary, with its take-apart always saying **（任务都留着） / (the tasks
stay)**, which research 133's round 2 showed removes the fear.

### 5.2 The jotted line (18 runs, shelf word fixed as 分组)

| | Clear | Jargon | Read as "mine until handed over" | Read as already started |
|---|---|---|---|---|
| **T1 待办 / To-do** | 2.67 | **2.67** | **4 / 6** | 0 / 6 |
| T2 稍后做 / Later | 3.00 | 3.33 | 2 / 6 | 0 / 6 |
| T3 草稿 / Draft | 2.50 | 3.17 | 2 / 6 | 0 / 6 |

待办 is the least jargon and the one read as the person's own until handed over; it is already the
glossary's counter noun for to-dos (D341). The wrong belief most raters named, for every word, was
about the button: that **交给 Ducter / Hand to Ducter** means it already started, or goes to a
person on the team. So the button names the act whole: **交给{name}去做 / Have {name} do it**, and
the row turns into the task's working row in place, so the result of the press is seen at once.

### 5.3 Pin

No rater assumed a pin is seen on other devices (48 of 48 unsure). Pins are kept on the home, so the
first pin's toast says so once: **置顶了。你的每台设备上都在最上面。/ Pinned. It's at the top on all
your devices.**

No `~/.claude/projects` folder was left: the one this run made
(`-private-tmp-…-scratchpad-raters`) was deleted; the list before and after is the same.

## 6. The visual: the metaphor rule

The pin, the group and the to-do each need a mark. Candidates, mapped:

| | Candidate | Maps well | False implications |
|---|---|---|---|
| 1 | **No metaphor**: the head is the group's name in the section-label face, a drawn chevron to fold; a to-do is an empty ring; a pin is the 置顶 head, no glyph per row | Every label literal | Pinned rows look like any row (fine: the head says it) |
| 2 | A drawn pushpin on each pinned row | Universal "pin" | Repeats on every row (noise); a pin reads as "stuck" |
| 3 | Each group a clay tray (a sunken ledge holding its rows) | Clay, holds things | A tray reads as a container you open; nested depth at 300 wide |
| 4 | A folder glyph per group | Familiar | Collides with the disk folder a project is (D654) |
| 5 | A coloured dot per group | Quick to scan | Dots are an AI-slop tell (D73); colour already means state |
| 6 | Stacked cards behind a group's head | "Several" | Reads as a deck to deal; heavy at 32 px rows |

Rubric (1–5: legibility without labels, mapping fidelity, scale to 300, state expressiveness,
emotional fit, distinctiveness, feasibility): 1 scores 4/4/5/5/4/3/5 = 30; 3 scores 3/4/3/4/5/4/3 =
26; 2 scores 4/3/3/3/3/2/5 = 23; 4 = 22, 6 = 21, 5 = 19. **Chosen: 1, no metaphor**, with the clay kept
where it already lives (the selected row is the knob on its ledge, D270; the group head's fold chevron
is the shared one). States stay the row marks the board already uses (flag, pebble, ring, tick,
cross, the Auto's lantern), so nothing new to learn.

## 7. Implications for Ducter

1. **One sidebar, the same on the overview and beside an opened task.** It replaces both the project
   column and the state-sorted rail. Order of its parts: 置顶 / Pinned, the groups (the person's and
   the partner's), the projects (automatic), the loose tasks and to-dos, Auto (one row each). The board
   keeps its attention ledger in the middle, unchanged.
2. **An Auto is one row.** Its rounds are never rows (Mac and web; fixes D542's flood).
3. **Pin** any row, per person, on the home, ordered by drag; Past's star becomes pin.
4. **Groups**: D360's 分组 opened to the person: made by name or drag, kept until removed, side by side
   by default; the partner may file into one, quietly, with Undo.
5. **To-dos**: a jotted line in the sidebar, handed over with one press.
6. **Rows**: one line by default, a second only to ask or to say why it stopped; no 它说; titles the
   partner's for every task, origin as a fact.
7. **The opened task** leads with its story (ask, what happened, where it stands), steps folded under
   their stretch, the log one press away.
8. **Fresh user**: no headings until there are two kinds of thing; one task is one row.
9. Owed: humans on the names; the web phone layout check on a real iPhone; a gist for every report
   (cost: one cheap-model call per report).

**Summary.** The left side has no owner: it is a project filter on the overview and a squeezed copy
of the board beside a task, and the board's Auto fold is switched off there, so an hourly Auto's
rounds flood it (60% of the author's tasks by count; 181 of 190 tasks last week in no project).
Recommended: one still sidebar the person owns (pins, groups, to-dos, projects as automatic groups,
one row per Auto), the board for attention as it is, and an opened task that reads as a story first.
