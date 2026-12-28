// The person's own lines in the Log, told apart from everyone else's by facts, never by meaning: their
// message to a partner, their typed reply on a card, their own words to a task, what they typed when
// they opened one. Not theirs: the rest of a brief (a to-do's text, a routine's, a set-up's, D1221),
// what a small app asks by itself, words relayed through the CLI, passed on by another partner, forwarded, the shared part
// of a share, an answer given for them. The stand-in (D965) and an Auto's reading of its own rounds
// (D1130) both stand on this one reading.
import type { Bodies, LogEvent } from "@ducter/protocol";
import { partnerOfStream } from "@ducter/protocol/src/partners.ts";

/** The one reading of whose words a line holds. */
export type OwnWords = ReturnType<typeof ownWordsOf>;

export function personLine(e: LogEvent): { text: string; at: string } | undefined {
  const line = (text: string | undefined, at = e.ts) => (text?.trim() ? { text: text.trim(), at } : undefined);
  if (e.kind === "user_msg") {
    if (partnerOfStream(e.stream) === undefined) return undefined;
    const b = e.body as Bodies["user_msg"];
    if (b.relayed || b.passed || b.forwarded || b.app?.ask) return undefined;
    return line(b.shared ? b.text.slice(0, b.shared.at) : b.text);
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

/**
 * D967, D1222: the same, held to the person this Ducter is for. What is said to a partner somebody else talks
 * to, or on its cards and tasks, is that person's word. Every place that lets something go on the person's
 * words (a goal, a message, a reply, a typed answer, their words to a task) reads them here.
 * `of`: the partner the task or the card belongs to, when the event itself doesn't say.
 */
export function ownWordsOf(someoneElse?: (persona: string | undefined) => boolean) {
  const other = (e: LogEvent, of?: string) => !!someoneElse && (someoneElse(e.persona) || someoneElse(partnerOfStream(e.stream)) || someoneElse(of));
  return {
    /** Said or done by somebody else who talks to one of the partners. */
    other,
    line: (e: LogEvent, of?: string) => (other(e, of) ? undefined : personLine(e)),
  };
}
