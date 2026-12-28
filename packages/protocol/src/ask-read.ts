// D1222 (design/goal-go.md): the one read before a question reaches the person, as the Log keeps it.

/** What came of it: ask (the card), go (a step inside work they handed over), answer (they said it already),
 *  own (the asker's own choice of method), waiting (the same matter is open already), elsewhere (nobody asked
 *  could carry a yes out, so the asker finds who can or says what can't be done), asked (they answered this
 *  very matter in words, or held it, and nothing is new: they aren't asked again, and nothing new is let go). */
export type AskWould = "ask" | "go" | "answer" | "own" | "waiting" | "elsewhere" | "asked";

/** Why. After the read, code's own: they can't write there, another task's review isn't there yet, too many at
 *  once, or it was sent back before and came again. */
export type AskWhy =
  | "handed" | "settled" | "method" | "open" | "nobody"
  | "never" | "theirs" | "held" | "outside" | "finding" | "no_words" | "unproven" | "no_answer"
  | "write_access" | "not_reviewed" | "failed" | "burst" | "again";

/** The `ask_read` event, on the "asks" stream: one for each question read, whatever came of it. */
export interface AskReadBody {
  id: string;
  /** The task that asked; absent: the partner. */
  taskId?: string;
  question: string;
  /** What a yes would do, in the asker's words. */
  does?: string;
  would: AskWould;
  why: AskWhy;
  acts?: string[];
  /** The person's words it stands on (`log:<seq>`, `rule:<id>`, `auto:<id>`, `task:<id>`), and the part quoted. */
  words?: string;
  quote?: string;
  /** Their words that hold it. */
  held?: string;
  /** The way taken, or their earlier answer put to this question; and how a way taken is undone. */
  answer?: string;
  undo?: string;
  /** The earlier question it is the same as, and what is new since. */
  same?: string;
  changed?: string;
  kind?: string;
  /** What Ducter itself did for it (a push, a pull request marked ready), as GitHub has it. */
  ref?: string;
  /** How long the read took. */
  ms?: number;
}

/** The `pr_finished` event, on the "asks" stream. */
export interface PrFinishedBody {
  pr: string;
  url: string;
  head: string;
  how: "merged" | "approved";
  /** The merge commit, or the comment that approved it. */
  ref: string;
  /** The task whose review it rests on. */
  review: string;
  /** The kept permission, and its words. */
  standing: string;
  words: string;
  /** Seen after the step: somebody commented, or pushed a newer commit, since the last check. */
  late?: "comment" | "commit";
}
