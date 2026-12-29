// D1222 (design/goal-go.md): the one read before a question reaches the person, as the Log keeps it.

/** What came of it: ask (the card), go (a step inside work they handed over), answer (they said it already),
 *  own (the asker's own choice of method), waiting (the same matter is open already), elsewhere (nobody asked
 *  could carry a yes out, so the asker finds who can or says what can't be done), asked (they answered this
 *  very matter in words, or held it, and nothing is new: they aren't asked again, and nothing new is let go). */
export type AskWould = "ask" | "go" | "answer" | "own" | "waiting" | "elsewhere" | "asked";

/** Why. After the read, code's own: they can't write there, another task's review isn't there yet, too many at
 *  once, it was sent back before and came again, they didn't all fit to be read (unread), its asker says it can't be
 *  undone (no_undo); or, since the reading began, they said to ask first (first), said or answered anything (moved), or its task ended or was stopped (ended). */
export type AskWhy =
  | "handed" | "settled" | "method" | "open" | "nobody"
  | "never" | "theirs" | "held" | "outside" | "finding" | "no_words" | "unproven" | "no_answer"
  | "write_access" | "not_reviewed" | "failed" | "burst" | "again" | "unread" | "no_undo" | "first" | "moved" | "ended";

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
  /** Their earlier answer was a no: nothing is done, and the asker is told so. */
  no?: true;
  /** The earlier question it is the same as, and what is new since. */
  same?: string;
  changed?: string;
  kind?: string;
  /** What Ducter itself did for it (a pull request opened or marked ready), as GitHub has it. */
  ref?: string;
  /** Ducter took these acts itself, and they went: written the moment they had. Absent: the task was told to, and nobody saw whether it did. */
  done?: true;
  /** How long the read took. */
  ms?: number;
}

/** The `ask_reading` event, on the "asks" stream: a task's questions are being read, and its report isn't kept yet. A stop in between loses them (`told`: the task has heard so). */
export interface AskReadingBody {
  taskId: string;
  questions: string[];
  /** The step Ducter was about to take for it: a stop after this, and nobody knows whether it went. */
  taking?: string[];
  told?: true;
}
