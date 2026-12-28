# 337: where work rests, and whose step was next

**2026-12-28, for D1214.** The author: work in progress seems to stop until they push it. Is that so, and is it one cause?
Source: the author's own Log on the home, four days to 2026-12-28 10:05 UTC, read only. Counts and causes only; no message,
title or name. The readings were made by a cheap model (Haiku) from the record as it stood at each stop.

## 1. How often work rests, and with what

VERIFIED as counts:

| | |
|---|---|
| Stops in four days | 2508 |
| with a question to the person open | 162 |
| done, nothing open | 415 |
| the same facts as the stop before | 632 |
| driven by a goal | 64 |
| no report yet | 17 |
| **open work and something new** | **1218**, by 57 tasks; 269 lasted 30 minutes or more |

**A first count was wrong.** It said 157 rests of 30 minutes or more after "done" with a pull request open and nothing armed. Counted
again over every task that ever looked after a pull request in the window, there are 187 such rests:

| Of the 187 | |
|---|---|
| It held no open pull request any more (let go, or closed) | 130 (1242 h) |
| Another live task had every one of them too | 36 (100 h) |
| Closed within ten minutes; the state was read late | 1 (75 h) |
| **Nobody had it** | **20 (64 h): 6 tasks, 7 pull requests** |

So "done, and nobody has it" is real and small. The larger costs were three others.

## 2. The causes

1. **The person's step, and nobody asked.** The work was ready and only a yes was left; the report said so to nobody in particular.
2. **Ready, and not out.** A merge conflict was solved in a local commit and pushed 77 minutes later, held for unrelated rework. "Carry
   on" is the wrong word there: the piece has to go first.
3. **Looking again at what is already watched.** Tasks set short timers to look at a pull request that Ducter reads every five minutes for
   them. One armed the same check up to seven times.
4. **News held for the end of the turn.** 240 lines about other tasks' reports were told in four days, all after the owner's turn. 20 heads
   came into conflict (11 pull requests, 12 tasks), 9 of them in the middle of a turn. An author in a long turn heard nothing.

One shape under all four: each watcher knows its own kind of waiting, and none says what is left and whose it is.

## 3. The reading, replayed

About 65 real stops, labelled by hand by one reader (an AI, who also wrote the prompt: a bias), stops where resting was right
included. Two runs of the final prompt gave the same totals:

| | Before | After |
|---|---|---|
| The person's step, noticed at that stop | 0 of 10 | 8 of 10 |
| A finished piece not out, noticed | 0 of 3 | 3 of 3 |
| Held back because the person said so, left alone | n/a | 1 of 1 |
| The person asked where resting was right | 0 of 38 | 1 of 38 |

- Both misses are readings of one task whose later reports no longer said that the review had passed; the stops beside them were caught.
- 4 to 5 of the 38 got a step of their own that wasn't needed. It is acted on only when nothing wakes the task soon.
- Against the two readings it replaces, on 69 real cases: 52 the same. Most of the rest are better (the old one went on where every step was
  another's); a few are worse (a last "confirm it arrived", an old brief read as still open).

## 4. A whole day

The heaviest day, every stop with new facts, at most one reading a task in ten minutes: 318 readings, 32 tasks, no failed answer, **$0.45**
(about $0.0014 each, 7 s). Waiting 30 seconds first leaves out the 59 that went on by themselves: 259 readings, about $0.37. Four days'
average is about 190 a day at most, $0.27.

Under D1214's rules that day would have brought, at most (INFERRED: the readings are real, what each task would have done isn't known):

- 29 messages to 14 tasks or fewer: 16 to ask the person, 6 to send a finished piece, 7 to carry on; one busy task got 11 of them;
- 49 timers held that only looked again;
- 7 looks by the partner.

Not each of the 16 is a new card: some had asked already, and the message says so.

## Implications for Ducter

1. Read where the work stands once, when it stops, instead of adding a watcher for each kind of stop.
2. Tell "ready and not out" apart from "still to do".
3. A finished step of the person's is worth asking for at once; the task asks, so nothing passes by its gates.
4. A watch Ducter already keeps replaces a task's own timer.
5. What another task found goes into the owner's turn.
6. Count again two weeks after release: rests with nobody's step, questions asked and how they were answered, messages that changed nothing.

**Summary.** The feeling is right, the first number wasn't: 20 rests of half an hour or more with nobody on the pull request, not 157. More was
lost to steps of the person's that nobody asked for, finished pieces that weren't sent, and timers looking at what was already watched.
