# 338: what of a person's words holds, and what an agent still remembers

**2026-12-28, for D1220.** The author asked for one large piece of work and it went wrong and kept stopping. D1192 gave the
task the person's words after every compaction. Which of them did it get, and what did that cost?
Source: the author's own Log on the home, read only, five long tasks; and the agents' source. Counts and shapes only; no
message text. The readings below were made by the cheapest model Codex offers (gpt-6-luna) from the record as it stood.

## 1. The newest words pushed out the ones that held

VERIFIED as counts, the record as 0.1.327 rendered it for one task (words; of them the partner's notes; left out for room):

| Time (UTC) | Words | Notes | Left out |
|---|---|---|---|
| 12-27 18:44 | 58 | 0 | 45 |
| 12-27 21:21 | 72 | 2 | 51 |
| 12-28 06:00 | 100 | 16 | 59 |
| 12-28 10:44 | 120 | 24 | 68 |

The room was 6,000 characters, filled newest first, so a "how is it going?" took the place of a standing want. The other
four tasks had 115, 29, 14 and 2 words; 65, 5, 0 and 0 were left out.

## 2. What a compaction leaves

| Agent | Instructions | Messages to it | |
|---|---|---|---|
| Claude Code | kept | none | VERIFIED: 113 compactions, each window starts again at about 14K whatever had been said |
| Codex, OpenAI's own service | kept | the newest 64,000 tokens, whole | VERIFIED: openai/codex 8eb11e410dab `compact_remote_v2.rs`; on the home, the start less what had been said is a steady 22 to 35K |
| Codex, any other provider | kept | the newest 20,000 tokens | VERIFIED in source (`compact.rs`), not seen running |

Codex counts a token as four UTF-8 bytes, so 1,000 characters of Chinese are 750 tokens and 1,000 of English 250. So on Codex
each copy of the list and the brief sent after a compaction stayed, and the next one stood on top of it. VERIFIED: one task
had 196 compactions in three days, a median window that started at 94.7K of 160K, and 1.03M tokens of input; a round's
task had its unchanged brief sent again 16 times out of 20, because what had been told was forgotten at a restart.

## 3. Can the cheapest model say what holds?

Labelled by hand before any answer was seen: must hold, over once done, either. The findings that shaped the reader:

- **It must not see the list when it reads what belongs.** A want it passed over with the list beside it, it picked out in
  6 of 6 readings without. VERIFIED, one message.
- **"None of it" is wrong now and then** on a message full of wants. Asked again, it finds them. VERIFIED.
- **Asked what a message ends, it ends far too much.** One that only added to the work was said to end fifteen earlier
  pieces, a "from now on" among them. Asked of those fifteen alone whether both could be kept, it let all fifteen stand; and
  it still ended the three that a real "replace all of it" had ended. VERIFIED, 4 messages.
- **One reading isn't enough to end anything.** Of a message that replaced the plan, single readings ended 0, 0 and 33 of 41
  earlier pieces, wants about names and look among them. So two must agree. VERIFIED, one message.
- Answers are numbers of sentences: it can't retell a word, and code cuts them out.

- **Made-up clear cases** (a trip and a report; five that replace or lift something, two that add, one that changes the plan), the reader
  as shipped, two runs: 16 of 16. Before its words named it, "you can show it to everyone now" was read as nothing that
  holds, and the "wait for my yes" it lifts would have stood. VERIFIED.
- Quoted lines (added after the check of D1220; four made-up messages, two runs, the same model): with the quoted line shown
  without a number and one sentence saying why, 8 of 8. Without that sentence 7 of 8: once it counted the quoted line and gave
  no usable answer. A want at the end of a line of about 1,500 characters, taken back later, was not ended in either of two
  runs: the first question shows 300 characters of each line, so it errs towards keeping. VERIFIED, small.

The five tasks replayed, message by message, against the labels. VERIFIED as counts, one run; the last two wordings (words
that lift a limit, the line about what was replaced) came after it and were checked on the made-up cases and in tests only:

| Task, time (UTC) | Wants in the record before | Now | Left out before | Now | Tokens now |
|---|---|---|---|---|---|
| the large one, 12-27 18:44 | 7 of 14 | 10 | 45 | 0 | 6,500 |
| 12-27 21:21 | 3 of 14 | 10 | 51 | 0 | 6,500 |
| 12-28 06:00 | 2 of 16 | 12 | 59 | 0 | 6,700 |
| 12-28 10:44 | 5 of 19 | 15 | 68 | 0 | 7,100 |
| a second, 115 messages (Claude Code) | 7 of 19 | 17 | 65 | 10 | 7,400 |
| a third, 29 messages | 1 of 2 | 2 | 5 | 0 | 1,600 |
| a fourth and fifth, 14 and 2 | none labelled | | 0 | 0 | 800, 200 |

The sizes above are from before the newest three came whole and each line's date was counted. The list by its size alone,
measured again on made-up Chinese messages that all hold, in tokens (UTF-8 bytes over four), with the lines shown. VERIFIED:

| Messages | Before | Now | Lines shown now |
|---|---|---|---|
| 400 of 20 characters | 8,975 | 6,062 | 223 |
| 3,000 of 20 characters | 8,977 | 6,063 | 223 |
| 400 of 300 characters | 6,596 | 6,339 | 24 |
| 400 of 4,000 characters | 13,272 | 13,230 | 22 |
| 50 of 16,000 characters (the most a list can be, about) | 22,237 | 22,241 | 22 |
| news that a plan of 40 pieces of 1,500 characters holds again | 45,521 | 1,556 | 12, the rest counted |

- Before the ends and the room, the reader kept something of every labelled want: 19 of 19, 19 of 19, 2 of 2.
- The four always missing were ended by one message of the person's that says the whole of what was asked is replaced. The
  labels say those four still stood; read literally, they didn't. In another run the two readings disagreed and ended none.
- **It keeps too much:** about half of what was labelled over once done (35 of 59, 15 of 35, 15 of 25, 6 of 11). Of the 79
  messages the reader kept something of and the labels didn't, 57 are what the partner told the task for its next step, 22 the
  person's own words. It costs room, not wants.
- "In the record" means its message is there with a piece of it; over the room a long one is cut and says where the rest is.
- A message costs 2 to 5 calls of about 9 seconds on a busy machine, in the background; the words themselves reach the
  task at once as before.

## 4. Told once: what it saves

INFERRED, a model over the real sequence of inputs and compactions, run with the old rules too, so like is compared with like:

| Task | | Compactions | Median start of a window | Input, tokens | Lists |
|---|---|---|---|---|---|
| the large one | old rules (measured: 196, 94.7K, 1.03M) | 145 | 90K | 1,030K | |
| | now | 132 to 135 | 81 to 86K | 573 to 618K | 37 to 40 |
| | if 48,000 could be relied on | 116 | 62K | 422K | 16 |
| rounds of one Auto | old rules (measured: 82, 89.1K, 452K) | 86 | 90K | 452K | |
| | now | 75 | 90K | 232K | 14 |
| a third | old rules (measured: 32, 81.9K, 97K) | 31 | 74K | 97K | |
| | now | 25 | 48K | 52K | 3 |

About three days of the large one: some 48 compactions a day before in the model, 44 to 45 after. The input is nearly halved;
the compactions fall by a tenth to a fifth. A long Codex session still climbs to its 64,000 tokens of old messages.

## Implications for Ducter

- What holds is decided once per message, by meaning, and kept in the Log; the room is for that, in tokens, not characters.
- The two mistakes don't cost the same. One want too many is a line; one lost is the work. So "none" and "this ends that"
  are each asked twice, and no answer keeps the words.
- Say a thing to a session once, and know from a fact per agent when it has forgotten. A list kept once also needs its
  size kept small: at 10,500 tokens in place of 6,000 most of the saving is gone.
- A model of cost is run with the old rules too: against the measured 196 the new rules seem to save a third of the
  compactions; against the same model, a tenth.
- Next, unmeasured: whether the work itself stays closer to what was asked. Only weeks of use will say.

**Summary.** The record had room for the newest words, not the ones that held. Now one cheap reading of each message, asked
twice where a mistake would lose something, says what holds; that is said to a session once for as long as it remembers.
