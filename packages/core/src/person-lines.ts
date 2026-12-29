// The person's own lines in the Log, told apart from everyone else's by facts, never by meaning: their
// message to a partner, their typed reply on a card, their own words to a task, what they typed when
// they opened one. Not theirs: the rest of a brief (a to-do's text, a routine's, a set-up's, D1221),
// what a small app asks by itself, words relayed through the CLI, passed on by another partner, forwarded, the shared part
// of a share, an answer given for them. The stand-in (D965) and an Auto's reading of its own rounds
// (D1130) both stand on this one reading.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { channelOf, partnerOfStream } from "@ducter/protocol/src/partners.ts";
import type { QuoteRef } from "@ducter/protocol/src/quote.ts";

/** One thing they typed in a message, and the parts they quoted that it was typed about. */
export interface Piece {
  text: string;
  beside?: QuoteRef[];
}
/**
 * What they typed in one message, piece by piece (D1222): a note is about the part it stands beside, and about no
 * other; the message's own words are about the parts left without a note, or about them all when each has one.
 */
export function piecesOf(b: Bodies["user_msg"]): Piece[] {
  const own = (b.shared ? b.text.slice(0, b.shared.at) : b.text).trim();
  const quotes = b.quotes ?? [];
  const bare = quotes.filter((q) => !q.note?.trim());
  const beside = bare.length ? bare : quotes;
  return [...(own ? [{ text: own, ...(beside.length ? { beside } : {}) }] : []), ...quotes.flatMap((q) => (q.note?.trim() ? [{ text: q.note.trim(), beside: [q] }] : []))];
}

/** The one reading of whose words a line holds. */
export type OwnWords = ReturnType<typeof ownWordsOf>;

export function personLine(e: LogEvent): { text: string; at: string } | undefined {
  // A conversation brought in from another app: nobody knows when it was typed, and it wasn't said to Ducter.
  return e.origin === "import" ? undefined : typedLine(e);
}

function typedLine(e: LogEvent): { text: string; at: string } | undefined {
  const line = (text: string | undefined, at = e.ts) => (text?.trim() ? { text: text.trim(), at } : undefined);
  if (e.kind === "user_msg") {
    if (partnerOfStream(e.stream) === undefined) return undefined;
    const b = e.body as Bodies["user_msg"];
    if (b.relayed || b.passed || b.forwarded || b.app?.ask) return undefined;
    return line(piecesOf(b).map((x) => x.text).join("\n"));
  }
  if (e.kind === "decision_resolved") {
    const b = e.body as Bodies["decision_resolved"];
    // D1222: the partner's message to a task closes its question as the person's answer; the words are the partner's.
    return b.by === "user" && b.option === "reply" && !b.relayed && e.origin !== "partner" ? line(b.text) : undefined;
  }
  if (!e.stream.startsWith("task:")) return undefined;
  if (e.kind === "task_event") {
    const b = e.body as Bodies["task_event"];
    return b.role === "user" && b.from === "user" ? line(b.text, b.at ?? e.ts) : undefined;
  }
  if (e.kind === "task_open") {
    const b = e.body as Bodies["task_open"];
    return b.origin === "you" ? line(b.own) : undefined;
  }
  return undefined;
}

/** Whether somebody else talked to that partner when the event `seq` was written; "unknown": nobody can say. */
export type SomeoneElse = (persona: string | undefined, seq?: number) => boolean | "unknown";

/**
 * D967, D1222: the same, held to the person this Ducter is for. What is said to a partner somebody else talks
 * to, or on its cards and tasks, is that person's word. Every place that lets something go on the person's
 * words (a goal, a message, a reply, a typed answer, their words to a task) reads them here.
 * Whose it was is a fact about when it was typed: a partner changed or removed since changes nothing.
 * `of`: the partner the task or the card belongs to, when the event itself doesn't say.
 */
export function ownWordsOf(someoneElse?: SomeoneElse) {
  const whose = (e: LogEvent, of?: string) => (someoneElse ? [e.persona, partnerOfStream(e.stream), of].map((p) => someoneElse(p, e.seq)) : []);
  const other = (e: LogEvent, of?: string) => whose(e, of).some(Boolean);
  return {
    /** Said or done by somebody else who talks to one of the partners, or not known to be the person's. */
    other,
    line: (e: LogEvent, of?: string) => (other(e, of) ? undefined : personLine(e)),
    /** One that may be theirs, though nobody can say so or when: it may hold something back, and lets nothing go. */
    maybe: (e: LogEvent, of?: string) => (whose(e, of).includes(true) || (e.origin !== "import" && !other(e, of)) ? undefined : typedLine(e)),
  };
}

/**
 * D967, D1222: whether a turn their message opened (`personSaid`) was opened by the person this Ducter is for: it
 * is they who talk to that partner, now and when the latest message there was typed. Not known is no.
 */
export function personTurn(log: Pick<LogStore, "read">, persona: string, someoneElse?: SomeoneElse): boolean {
  if (someoneElse?.(persona)) return false;
  const last = log.read({ stream: channelOf(persona), kinds: ["user_msg"], limit: 1 }).at(-1);
  return !last || !ownWordsOf(someoneElse).other(last);
}
