// D1282: a step Ducter takes at a door that asks nobody (open_pr, one Auto's reviewed pull requests) goes by a
// permission kept earlier. What the person said or tapped about this very work since counts for more, as it does at the
// asking door, by the same words and the same reading: a question about the step that waits for them, a Not now on it,
// and a line of theirs that holds it back. What can't be read holds it too. Nothing said, nothing read.
import type { Bodies, StandingView } from "@ducter/protocol";
import type { AskReadBody } from "@ducter/protocol/src/ask-read.ts";
import { askPacket, heldBack, type AskWords, type AskWordsDeps } from "./ask-gate.ts";
import { plainAsk } from "./decisions.ts";

/**
 * open    a question of this task about the step waits for them;
 * left    they tapped Not now on one, and nothing let the step go since;
 * held    words of theirs about this work put it off;
 * unread  such words are there and couldn't be read.
 */
export type TheirWord = "open" | "left" | "held" | "unread";

export interface TheirWordDeps extends AskWordsDeps {
  ask: () => ((prompt: string) => Promise<{ text: string }>) | undefined;
  now?: () => number;
}

/** What stands against taking these acts for this task on the permission `by`; undefined: nothing. */
export function createTheirWord(o: TheirWordDeps) {
  const { log } = o;
  return async (taskId: string, acts: readonly string[], by: StandingView, q: { question: string; does: string }): Promise<TheirWord | undefined> => {
    const reads = new Map(log.read({ stream: "asks", kinds: ["ask_read"], text: taskId, limit: Number.MAX_SAFE_INTEGER }).map((e) => [(e.body as AskReadBody).id, e]));
    const hits = (x: readonly string[] | undefined) => !!x?.some((a) => acts.includes(a));
    /** By what a yes to it was read to do, never by the step its task named; not read, it may be about this. */
    const about = (d: Bodies["decision"]) => ((r) => (r?.acts ? hits(r.acts) : plainAsk(d)))(reads.get(d.askRead ?? "")?.body as AskReadBody | undefined);
    const cards = new Map(log.read({ kinds: ["decision"], text: taskId, limit: Number.MAX_SAFE_INTEGER }).flatMap((e) => ((d) => (d.taskId === taskId && about(d) ? [[d.decisionId, e] as const] : []))(e.body as Bodies["decision"])));
    const first = Math.min(...[...cards.values()].map((e) => e.seq));
    const answers = cards.size ? log.read({ kinds: ["decision_resolved"], fromSeq: first, limit: Number.MAX_SAFE_INTEGER }).filter((e) => cards.has((e.body as Bodies["decision_resolved"]).decisionId)) : [];
    const closed = new Set(answers.map((e) => (e.body as Bodies["decision_resolved"]).decisionId));
    if ([...cards.keys()].some((id) => !closed.has(id))) return "open";
    const tied = !!by.taskId;
    // The newest thing that settled the step itself: a Go of theirs, their words read as one, or this task's own permission.
    const went = [
      ...answers.filter((e) => (e.body as Bodies["decision_resolved"]).option === "go"),
      ...[...reads.values()].filter((e) => ((b) => b.taskId === taskId && (b.would === "go" || (b.would === "answer" && !b.no)) && hits(b.acts))(e.body as AskReadBody)),
    ].map((e) => e.ts);
    const since = [...went, ...(tied ? [by.createdAt] : [])].sort().at(-1) ?? "";
    if (answers.some((e) => ((b) => b.option === "hold" && b.by === "user")(e.body as Bodies["decision_resolved"]) && e.ts >= since)) return "left";
    const body: Bodies["decision"] = { decisionId: "-", taskId, question: q.question, goLabel: q.does, defaultOption: "hold", reversible: false };
    const { packet, facts } = await askPacket(o, { body, persona: log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.persona ?? "default", before: log.head() + 1, at: new Date(o.now?.() ?? Date.now()).toISOString() });
    if (facts.missing || facts.unread) return "unread";
    const rule: AskWords = { id: `rule:${by.id}`, at: by.createdAt, text: by.by === "tap" ? "" : by.text, ...(tied ? { tied: true as const } : {}) };
    const ask = o.ask();
    const read = async (p: string) => {
      try {
        return (await ask?.(p))?.text;
      } catch (err) {
        console.warn(`[asks] ${taskId}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const held = await heldBack(read, packet.own.filter((w) => w.at >= since || w.weak), rule, acts, { rule });
    return held === undefined ? "unread" : held ? "held" : undefined;
  };
}
