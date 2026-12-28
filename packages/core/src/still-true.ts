// D1222: a reading takes seconds, and so do the checks after it. Is what it said still so? The one answer,
// asked right before every step Ducter takes by itself and before every answer that goes to a task. Anything
// new makes the old reading worthless: then the person is asked.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { AskWhy } from "@ducter/protocol/src/ask-read.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { partnerOfStream } from "@ducter/protocol/src/partners.ts";
import { ownWordsOf } from "./person-lines.ts";

export interface StillDeps {
  log: LogStore;
  on: () => boolean;
  /** They said to ask first, about this task or about everything. */
  asksFirst: (taskId?: string) => boolean;
  /** The task is still at it: not ended, dropped, or stopped by the person. */
  live?: (taskId: string) => boolean;
  /** Their kept permissions, by id. */
  standing: () => readonly { id: string }[];
  someoneElse?: (persona: string | undefined) => boolean;
}

/** What a verdict rests on: the earlier card it waits for, the words it goes by. */
export interface RestsOn {
  would: string;
  same?: string;
  words?: string;
}
/** Why it no longer holds; undefined: it does. */
export type Still = (v?: RestsOn) => AskWhy | undefined;

export function createStill(o: StillDeps) {
  const theirs = ownWordsOf(o.someoneElse);
  /** Any word, tap or stop of theirs, whatever it is about: what it means is for a reading to say, not for code. */
  const spoke = (e: LogEvent): boolean => {
    if (theirs.other(e)) return false;
    if (e.kind === "user_msg") return partnerOfStream(e.stream) !== undefined && !(e.body as Bodies["user_msg"]).app?.ask;
    if (e.kind === "decision_resolved") return (e.body as Bodies["decision_resolved"]).by === "user";
    const b = e.body as Bodies["task_event"];
    const raw = b.raw as { stands?: unknown; endedByPerson?: unknown } | undefined;
    return (b.role === "user" && b.from === "user") || raw?.stands === true || raw?.endedByPerson === true;
  };
  const closed = (id: string) => o.log.read({ kinds: ["decision_resolved"], text: id, limit: 20 }).some((e) => (e.body as Bodies["decision_resolved"]).decisionId === id);
  /** Taken when the reading begins, before its words are gathered. */
  return (taskId?: string): Still => {
    const since = o.log.head();
    return (v) => {
      if (!o.on() || o.asksFirst(taskId)) return "first";
      if (taskId && o.live && !o.live(taskId)) return "ended";
      if (v?.would === "waiting" && v.same && closed(v.same)) return "moved";
      const rule = v?.words?.startsWith("rule:") ? v.words.slice("rule:".length) : undefined;
      if (rule && !o.standing().some((s) => s.id === rule)) return "moved";
      return o.log.read({ kinds: ["user_msg", "task_event", "decision_resolved"], fromSeq: since + 1, limit: Number.MAX_SAFE_INTEGER }).some(spoke) ? "moved" : undefined;
    };
  };
}
