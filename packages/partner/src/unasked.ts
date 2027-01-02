// D1284: a turn the person didn't open. What it says is folded into its subject's line unless it needs them, is what
// they asked for, or corrects what they were told (core/src/fold.ts); here is only which turns those are, and what
// the partner reads about it.
import type { Bodies, LogEvent } from "@ducter/protocol";

export const SAY_WHYS = ["needs", "result", "change"] as const;
export type SayWhy = (typeof SAY_WHYS)[number];

/** One trigger that came from the work, not from the person: nobody typed, tapped or asked to be told then. */
function fromWork(e: LogEvent): boolean {
  switch (e.kind) {
    case "report":
    case "until":
    case "next_step":
    case "task_talk":
    case "keep_stuck":
    case "mend":
    case "letter_old":
    case "bridge_msg":
      return true;
    case "waiter":
      return (e.body as Bodies["waiter"]).setBy === "task"; // one the partner set may be what they asked to be told
    default:
      return false; // anything else, a kind added later too, speaks as it always did
  }
}

export const unopened = (batch: readonly LogEvent[]): boolean => batch.length > 0 && batch.every((e) => e.seq > 0 && fromWork(e));

/** What Ducter itself found out: these say in their own text what is told and when nothing is, so the note adds nothing (with it, the partner told the person of an Auto that only waits). */
const OWN_RULE = new Set<LogEvent["kind"]>(["keep_stuck", "next_step"]);
export const saysWhatToTell = (batch: readonly LogEvent[]): boolean => batch.every((e) => OWN_RULE.has(e.kind));

/** The tasks whose news it is, the first one first. */
export const tasksOf = (batch: readonly LogEvent[]): string[] => [...new Set(batch.flatMap((e) => (e.body as { taskId?: string }).taskId ?? []))];

export const UNASKED_NOTE =
  "[nobody asked] They didn't open this turn: the work did. What you write goes on this subject's one line, where they look when they come back. It is worth a message of its own only for one of three reasons, and then you say it with say and its why: needs (only they can do or decide it, or nobody will unless they hear of it; a choice is a card, never a question in prose, and the card says it all: no message beside it), result (what they asked for is done, or can't be done; not a step on the way), change (something you told them is no longer so; put what you told them in before). Progress, a wait that ends by itself, a round with nothing new: do the work, and write one plain line or nothing.";

type Read = { steps: { who: "own" | "person" | "agent" | "outside"; what: string; pr?: string }[] };
const WHOSE = { person: "the user's step", own: "its own step", agent: "another task's step", outside: "waits for something outside" } as const;

/** Whose step is next for a task that says it is blocked, as its record was read (D1214). */
export function stepLine(title: string, r: Read | undefined): string | undefined {
  if (!r?.steps.length) return undefined;
  const steps = r.steps.slice(0, 4).map((s) => `${WHOSE[s.who]}${s.pr ? ` (${s.pr})` : ""}: ${s.what}`);
  return `[whose step, read from the record of "${title}"] ${steps.join("; ")}.${r.steps.some((s) => s.who === "person") ? "" : " None of it is the user's."} The reading may be off.`;
}
