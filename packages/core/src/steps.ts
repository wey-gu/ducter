// D1282: a step that leaves (a write in a connection, a comment, a review) has one record, whoever let it go: the Log's
// own line of it, there before it goes (`sending`) and ended after. Every door goes through `once`: a Go on a card, a
// kept permission, a round, a list, what goes on after a start. So a step that went while a card stood open, or while
// words were being read, isn't taken a second time, and one that was cut is known to be.
import { createHash } from "node:crypto";
import type { Bodies, EventKind, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { stableJson } from "./connections.ts";

export type Step =
  | { on: "connection"; connectionId: string; action: string; input: unknown; account?: string; taskId?: string; }
  /** text: a review, which is another one with other words; a comment for a task is the one comment, however it is worded. */
  | { on: "source"; op: Bodies["source_write"]["op"]; ref: string; taskId?: string; text?: string };
/** lost: it began, and no answer says what came of it. */
export interface Went {
  state: "done" | "lost";
  link?: string;
  summary?: string;
  unsure?: true;
}
export interface Steps {
  /** Takes the step, unless it went (or may have) after `since`: a card's own place in the Log, or where its asker began. */
  once<R>(s: Step, since: number, run: () => Promise<R>): Promise<{ ran: R } | { went: Went }>;
  went(s: Step, since: number): Went | undefined;
  /** The newest try of a comment or a review began and never ended: it may be there. */
  cut(s: Step): boolean;
}

const ALL = Number.MAX_SAFE_INTEGER;
/** As the Log keeps a comment's words. */
export const KEPT_TEXT = 600;
const KIND: Record<Step["on"], EventKind> = { connection: "connection_call", source: "source_write" };

/** A comment nobody's task makes is told apart by its words too. */
const byText = (s: Extract<Step, { on: "source" }>) => s.op === "review" || !s.taskId;

export function createSteps(o: { log: Pick<LogStore, "read"> }): Steps {
  const going = new Map<string, Promise<unknown>>();
  const nameOf = (s: Step) => createHash("sha256").update(s.on === "connection" ? stableJson([s.connectionId, s.action, s.input, s.account ?? "", s.taskId ?? ""]) : stableJson([s.op, s.ref, byText(s) ? (s.text ?? "") : (s.taskId ?? "")])).digest("hex");

  const inputOf = (b: Bodies["connection_call"]) => (b.input ?? o.log.read({ kinds: ["connection_call"], text: b.callId, fromSeq: 0, limit: 20 }).map((e) => e.body as Bodies["connection_call"]).find((x) => x.callId === b.callId && x.input !== undefined)?.input) as { input?: unknown; account?: string } | undefined;
  const isIt = (s: Step, e: LogEvent): boolean => {
    if (s.on === "source") {
      const b = e.body as Bodies["source_write"];
      return b.op === s.op && b.item.ref === s.ref && (byText(s) ? (b.text ?? "") === (s.text ?? "").slice(0, KEPT_TEXT) : b.taskId === s.taskId);
    }
    const b = e.body as Bodies["connection_call"];
    if (b.op !== "write" || b.list || b.undoOf || b.words || b.already || b.connectionId !== s.connectionId || b.action !== s.action || b.taskId !== s.taskId || !["sending", "done", "failed"].includes(b.state)) return false;
    const kept = inputOf(b);
    return !!kept && (kept.account ?? "") === (s.account ?? "") && stableJson(kept.input) === stableJson(s.input);
  };
  /** Its tries after `since`, each as it stands now, oldest first. */
  const tries = (s: Step, since: number): LogEvent[] => {
    const by = new Map<string, LogEvent>();
    for (const e of o.log.read({ kinds: [KIND[s.on]], fromSeq: since + 1, limit: ALL, text: s.on === "connection" ? s.action : s.ref }))
      if (isIt(s, e)) ((id) => (by.delete(id), by.set(id, e)))((e.body as { callId?: string }).callId ?? `${e.seq}`);
    return [...by.values()];
  };
  const api: Steps = {
    went(s, since) {
      const e = tries(s, since).findLast(({ body }) => ((b) => b.state !== "failed" || b.lost)(body as { state: string; lost?: true }));
      if (!e) return undefined;
      const b = e.body as { state: string; link?: string; summary?: string; unsure?: true };
      return { state: b.state === "done" ? "done" : "lost", ...(b.link ? { link: b.link } : {}), ...(b.summary ? { summary: b.summary } : {}), ...(b.unsure ? { unsure: true } : {}) };
    },
    cut: (s) => !going.has(nameOf(s)) && (tries(s, -1).at(-1)?.body as { state?: string } | undefined)?.state === "sending",
    async once(s, since, run) {
      const name = nameOf(s);
      while (going.has(name)) await going.get(name);
      const went = api.went(s, since);
      if (went) return { went };
      const p = run();
      const over = p.then(() => {}, () => {}).finally(() => going.delete(name));
      going.set(name, over);
      return { ran: await p };
    },
  };
  return api;
}
