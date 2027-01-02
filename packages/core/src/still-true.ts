// D1222: a reading takes seconds, and so do the checks after it. Is what it said still so? The one answer,
// asked right before every step Ducter takes by itself and before every answer that goes to a task. Anything
// new makes the old reading worthless: then the person is asked.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { AskWhy } from "@ducter/protocol/src/ask-read.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { partnerOfStream } from "@ducter/protocol/src/partners.ts";
import { ownWordsOf, type SomeoneElse } from "./person-lines.ts";

export interface StillDeps {
  log: LogStore;
  on: () => boolean;
  /** They said to ask first, about this task or about everything. */
  asksFirst: (taskId?: string) => boolean;
  /** The task is still at it: not ended, dropped, or stopped by the person. */
  live?: (taskId: string) => boolean;
  /** Their kept permissions, by id. */
  standing: () => readonly { id: string }[];
  someoneElse?: SomeoneElse;
}

/** What a verdict rests on: the earlier card it waits for, the words it goes by. */
export interface RestsOn {
  would: string;
  no?: true;
  same?: string;
  words?: string;
}
/** Why it no longer holds; undefined: it does. */
export type Still = (v?: RestsOn) => AskWhy | undefined;

/** Whose words count: one task's, several tasks', or every task's (what is being kept is for more than one). The conversation's always do. */
export type SaidTo = string | readonly string[] | "any task" | undefined;

/** Whether the person said, tapped or stopped anything since it was made, in these tasks or to their partner; what they say to another task is about that one. What it means is for a reading to say, not for code. */
export function createSaid(o: Pick<StillDeps, "log" | "someoneElse">) {
  const theirs = ownWordsOf(o.someoneElse);
  const taskOf = (id: string) => (o.log.read({ kinds: ["decision"], text: id, limit: 20 }).find((e) => (e.body as Bodies["decision"]).decisionId === id)?.body as Bodies["decision"] | undefined)?.taskId;
  const spoke = (e: LogEvent, to: SaidTo): boolean => {
    const about = (id: string) => to === "any task" || (typeof to === "string" ? id === to : !!to?.includes(id));
    if (theirs.other(e)) return false;
    if (e.kind === "user_msg") return partnerOfStream(e.stream) !== undefined && !(e.body as Bodies["user_msg"]).app?.ask;
    if (e.kind === "decision_resolved") return ((b) => b.by === "user" && ((t) => !t || about(t))(taskOf(b.decisionId)))(e.body as Bodies["decision_resolved"]);
    const b = e.body as Bodies["task_event"];
    const raw = b.raw as { stands?: unknown; endedByPerson?: unknown } | undefined;
    return about(b.taskId) && ((b.role === "user" && b.from === "user") || raw?.stands === true || raw?.endedByPerson === true);
  };
  return (to?: SaidTo) => {
    const since = o.log.head();
    return () => o.log.read({ kinds: ["user_msg", "task_event", "decision_resolved"], fromSeq: since + 1, limit: Number.MAX_SAFE_INTEGER }).some((e) => spoke(e, to));
  };
}

/** The one thing every door that waits asks again after each wait: whether they stopped, dropped, took back or said anything since. */
export function createStill(o: StillDeps) {
  const said = createSaid(o);
  const closed = (id: string) => o.log.read({ kinds: ["decision_resolved"], text: id, limit: 20 }).some((e) => (e.body as Bodies["decision_resolved"]).decisionId === id);
  /** Taken when the reading begins, before its words are gathered. */
  return (taskId?: string): Still => {
    const spoken = said(taskId);
    return (v) => {
      const rule = v?.words?.startsWith("rule:") ? v.words.slice("rule:".length) : undefined;
      // Switched off, only what they let go by a permission of its own goes on.
      if ((!o.on() && !rule) || o.asksFirst(taskId)) return "first";
      if (taskId && o.live && !o.live(taskId)) return "ended";
      if (v?.would === "waiting" && v.same && closed(v.same)) return "moved";
      if (rule && !o.standing().some((s) => s.id === rule)) return "moved";
      return spoken() ? "moved" : undefined;
    };
  };
}
