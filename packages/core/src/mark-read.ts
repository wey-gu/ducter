// D1302: whether a task's `agent` mark (D780) is right, read again from the record. Until D1217 work that one of the
// person's own tasks handed to an Auto of theirs was marked as another agent's words; such a mark stays on the task
// and goes on to what follows it (D1238). It is wrong only where the Log shows every origin of it to be a hand-over,
// or the news, of an own task that carries no mark by this same reading. Whatever isn't shown keeps the mark, and no
// other kind is ever dropped. Only what Ducter itself wrote is read (the openings, the hand-off records, the
// messages by their seq or id), never what a text says of itself. Each read is of one task's stream or by seq.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { HandoffBody } from "@ducter/protocol/src/handoff.ts";
import { LOCAL_MSG } from "@ducter/protocol/src/helpers.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { untrustedOf } from "@ducter/protocol/src/untrusted.ts";

/** Hand-overs followed up; past it the mark stays. */
const DEPTH = 8;
const OPENS = 200;
const LETTERS = 50;

export interface MarkRead {
  /** The own tasks this task's mark came from, when that is all it came from; undefined: the mark stays. */
  wrong(taskId: string): string[] | undefined;
}

export function createMarkRead(o: { log: LogStore; handoffs: () => readonly HandoffBody[] }): MarkRead {
  const { log } = o;
  const opensOf = (id: string) => log.read({ stream: `task:${id}`, kinds: ["task_open"], limit: OPENS }).map((e) => e as LogEvent<"task_open">);
  const letterOf = (messageId: string) =>
    log.read({ stream: "channel", kinds: ["bridge_msg"], text: messageId, limit: LETTERS }).map((e) => e.body as Bodies["bridge_msg"]).find((b) => b.direction === "in" && b.messageId === messageId);
  /** The own task that handed this; undefined: somebody else's words, or nobody can say whose. */
  const giver = (b: Bodies["bridge_msg"] | undefined) => (b?.direction === "in" && b.mine && b.helper && b.fromTask && !b.outside?.length && !b.binding ? [b.fromTask] : undefined);
  /**
   * Who added to a record, where the addition doesn't name them. Before D1252 only the record's own giver could (its key
   * holds who gave it), and no letter was written for it; since then another's addition always comes with its letter.
   */
  const added = (by: string, messageId: string | undefined): string[] | undefined => {
    if (!messageId?.startsWith(LOCAL_MSG)) return undefined;
    const l = letterOf(messageId);
    return l ? giver(l) : [by];
  };
  /** The own tasks whose words woke the turn that opened it; undefined: something else did too. */
  const woke = (seq: number): string[] | undefined => {
    const e = log.read({ fromSeq: seq, limit: 1 })[0];
    if (e?.seq !== seq) return undefined;
    if (e.kind === "bridge_msg") return giver(e.body as Bodies["bridge_msg"]);
    const b = e.body as { taskId?: string; with?: string; reports?: { taskId?: string }[] };
    const ids = ["report", "mend", "until", "waiter", "next_step"].includes(e.kind) ? [b.taskId] : e.kind === "task_talk" ? [b.taskId, b.with] : e.kind === "keep_stuck" ? [b.taskId, ...(b.reports ?? []).map((r) => r.taskId)].filter(Boolean) : [];
    return ids.length && ids.every(Boolean) ? (ids as string[]) : undefined;
  };

  /** Where its mark came from, all of it; undefined: not all of it is shown. None: it carries no mark. */
  const origins = (id: string): string[] | undefined => {
    const opens = opensOf(id);
    if (!opens.length || opens.length === OPENS || opens.some((e) => e.body.imported)) return undefined;
    const kinds = opens.flatMap((e) => untrustedOf(e.body.untrusted)?.from ?? []);
    if (!kinds.length) return [];
    if (kinds.some((k) => k !== "agent")) return undefined;
    const from = new Set<string>();
    const add = (ids: readonly string[] | undefined) => (ids ? (ids.forEach((x) => from.add(x)), true) : false);
    for (const { body: b } of opens) {
      const c = b.cause as { turn?: number[]; message?: string } | undefined;
      // Words of theirs, a round, a cause this doesn't know: none of them says where another agent's words came from.
      if (c && !(c.turn?.length ? c.turn.every((s) => add(woke(s))) : c.message ? add(giver(letterOf(c.message))) : false)) return undefined;
      for (const old of [b.replaces, b.from]) if (old && old !== id && opensOf(old).some((e) => untrustedOf(e.body.untrusted))) from.add(old);
    }
    for (const h of o.handoffs()) {
      if (h.taskId !== id) continue;
      if (h.outside?.length || h.from.agent || h.from.chat || h.from.binding || h.from.space) return undefined;
      if (!h.from.task) return undefined;
      from.add(h.from.task);
      if (!(h.adds ?? []).every((x) => add(x.task ? [x.task] : added(h.from.task!, x.messageId)))) return undefined;
    }
    // A letter its opening named, whatever woke that turn: Ducter answered it as taken by this task.
    const said = log.read({ stream: "channel", kinds: ["bridge_msg"], text: id, fromSeq: opens[0]!.seq, limit: LETTERS }).map((e) => e.body as Bodies["bridge_msg"]).filter((b) => b.direction === "out" && b.taskId === id && b.inReplyTo);
    if (said.length === LETTERS || !said.every((b) => add(giver(letterOf(b.inReplyTo!))))) return undefined;
    return from.size ? [...from] : undefined;
  };

  /** `above`: the tasks on the way here; a hand-over that leads back to one of them shows nothing. */
  const clean = (id: string, above: ReadonlySet<string>): boolean => {
    if (above.has(id) || above.size > DEPTH) return false;
    const from = origins(id);
    return !!from && from.every((x) => clean(x, new Set([...above, id])));
  };
  return {
    wrong(taskId) {
      const from = origins(taskId);
      return from?.length && from.every((x) => clean(x, new Set([taskId]))) ? from : undefined;
    },
  };
}
