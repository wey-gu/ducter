# A piece of work's path (D1271)

What has happened in a piece of work, as facts in order, and what is being done now. No screen shows it yet: it is what the pictures of
Tasks will be made from. **Who:** somebody who opens Tasks with many things under way and wants to know, for each, how far it came
without reading what its tasks wrote. **Before:** a state and a sentence. **After:** steps that happened, each once, and one sentence for now.
Nothing to turn on and no word to learn: "path" is ours, never on a screen.

## The kinds

A closed set (`packages/protocol/src/paths.ts`); the words come from each client's own strings.

| Kind | It stands on | Once per |
|---|---|---|
| `begun` | the first commits in its own copies (`commits_made`), when nothing was made before | work |
| `pr_up` | the first look that finds it open; not one opened before the work began | pull request |
| `changes_asked`, `changes_answered` | a review that asks for changes or leaves notes on the code; the next new head | round |
| `checks_failed`, `checks_passed` | the checks at a look; passed only after they had failed | turn |
| `merged`, `released` | the look; the first release whose tag holds the merge commit | pull request |
| `item_made` | a thing on its list made or closed (`pieces`), at the time it was made | thing |
| `closer` | more of a goal met than ever before (`until_try.progress`) | step |
| `shown` | a report with pictures or files not shown before | run of them |
| `answered` | the person's own answer to a question | question |
| `outside` | Ducter's own act: a connection's write that came back done, a write to a to-do's app, a call that ended done, a checkout the person paid | act |
| `done` | the task says it is done, again only after it made something more; never a round | |

- **Only what is proven.** An allowed step that nobody saw happen is no milestone: a Go on a phone's tap or a saved card proves the Go.
- **A question asked is not a step;** while it is open it is the card's state. Its answer is.
- **Another agent's reading of a result (D437) is not a step:** it was asked and answered inside one report.
- **A path only grows.** What a shorter Log says begins what a longer one says, so a window is sent only what is new. `at` can be before
  an earlier milestone's (a list is read a while after its things were made): show them by `at` (`byTime`).

## Several tasks

One path for all of them: the same pull request, thing or question once. A task opened to look at the work of another task **in the same path**
adds only what is the person's or the pull request's (an answer, a merge). A review the person asked for by itself is the work, and has
its own steps.

## Now

The last sentence the newest task at work wrote, plain, with its time. It comes from the steps already in the Log; nothing is kept for it.

## What it costs

Nothing is written, and a start reads nothing. The first look at a task reads that task's own lines (by `events_stream_kind`); the first look at any also reads
the questions, phone calls and writes that lie on the channels, once. Many new paths are read a few at a time, so the home goes on in between. After that everything comes from events, for as long as somebody looks.
A window says which paths it looks at (`paths_look`), gets each whole once and then its news (`paths`), gathered over half a second.

Releases are the one new question to GitHub: each half hour, one call for each repository with pull requests merged in the last 14 days and not
released, and one more for each such pull request and new release. The answer is `seen.released` on a quiet `owned_news` line: nobody is told.
