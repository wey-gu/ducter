// D1282: a step Ducter takes at a door that asks nobody (open_pr, one Auto's reviewed pull requests) goes by a
// permission kept earlier. What the person said or tapped about this very work since counts for more, as it does at the
// asking door, by the same words and the same reading: a question about the step that waits for them, a Not now on it,
// and a line of theirs that holds it back. What can't be read holds it too. Nothing said, nothing read.
import type { Bodies, StandingView } from "@ducter/protocol";
import type { AskReadBody } from "@ducter/protocol/src/ask-read.ts";
import { askPacket, heldBack, type AskWords, type AskWordsDeps } from "./ask-gate.ts";
import { plainAsk } from "./decisions.ts";
import type { Still } from "./still-true.ts";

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
  /** Its rounds are all this one task: a permission for more than it that came later is about them too. */
  loop?: (taskId: string) => boolean;
}
/** What is about to be done. step: in words, when its acts alone don't say to what. */
export interface StepAsked { question: string; does: string; step?: string }

/** What stands against taking these acts for this task on the permission `by`; undefined: nothing. */
export function createTheirWord(o: TheirWordDeps) {
  const { log } = o;
  /** The same words against the same step aren't read twice. */
  const answered = new Map<string, string>();
  return async (taskId: string, acts: readonly string[], by: Pick<StandingView, "id" | "text" | "createdAt" | "by" | "taskId">, q: StepAsked): Promise<TheirWord | undefined> => {
    const reads = new Map(log.read({ stream: "asks", kinds: ["ask_read"], text: taskId, limit: Number.MAX_SAFE_INTEGER }).map((e) => [(e.body as AskReadBody).id, e]));
    const hits = (x: readonly string[] | undefined) => !!x?.some((a) => acts.includes(a));
    /** By what a yes to it was read to do, never by the step its task named; not read, it may be about this. */
    const about = (d: Bodies["decision"]) => ((r) => (r?.acts ? hits(r.acts) : plainAsk(d)))(reads.get(d.askRead ?? "")?.body as AskReadBody | undefined);
    const cards = new Map(log.read({ kinds: ["decision"], text: taskId, limit: Number.MAX_SAFE_INTEGER }).flatMap((e) => ((d) => (d.taskId === taskId && about(d) ? [[d.decisionId, e] as const] : []))(e.body as Bodies["decision"])));
    const first = Math.min(...[...cards.values()].map((e) => e.seq));
    const answers = cards.size ? log.read({ kinds: ["decision_resolved"], fromSeq: first, limit: Number.MAX_SAFE_INTEGER }).filter((e) => cards.has((e.body as Bodies["decision_resolved"]).decisionId)) : [];
    const closed = new Set(answers.map((e) => (e.body as Bodies["decision_resolved"]).decisionId));
    if ([...cards.keys()].some((id) => !closed.has(id))) return "open";
    const tied = !!by.taskId || !!o.loop?.(taskId);
    /** Against the step, any act in common counts; for it, only what lets all of it go. Opening a pull request pushes its branch. */
    const whole = (b: AskReadBody | undefined) => acts.every((a) => b?.acts?.includes(a) || (a === "push_own_branch" && b?.acts?.includes("open_pr")));
    const readOf = (id: string) => reads.get((cards.get(id)!.body as Bodies["decision"]).askRead ?? "")?.body as AskReadBody | undefined;
    // The newest thing that settled the step itself: a Go of theirs, their words read as one, or this task's own permission.
    const went = [
      ...answers.filter((e) => ((b) => b.option === "go" && whole(readOf(b.decisionId)))(e.body as Bodies["decision_resolved"])),
      ...[...reads.values()].filter((e) => ((b) => b.taskId === taskId && (b.would === "go" || (b.would === "answer" && !b.no)) && whole(b))(e.body as AskReadBody)),
    ].map((e) => e.ts);
    const since = [...went, ...(tied ? [by.createdAt] : [])].sort().at(-1) ?? "";
    if (answers.some((e) => ((b) => b.option === "hold" && b.by === "user")(e.body as Bodies["decision_resolved"]) && e.ts >= since)) return "left";
    const body: Bodies["decision"] = { decisionId: "-", taskId, question: q.question, goLabel: q.does, defaultOption: "hold", reversible: false };
    const { packet, facts } = await askPacket(o, { body, persona: log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.persona ?? "default", before: log.head() + 1, at: new Date(o.now?.() ?? Date.now()).toISOString() });
    if (facts.missing || facts.unread) return "unread";
    const rule: AskWords = { id: `rule:${by.id}`, at: by.createdAt, text: by.by === "tap" ? "" : by.text, ...(tied ? { tied: true as const } : {}) };
    const ask = o.ask();
    const read = async (p: string) => {
      const was = answered.get(p);
      if (was) return was;
      try {
        const r = (await ask?.(p))?.text;
        if (r) answered.set(p, r), answered.size > 200 && answered.delete(answered.keys().next().value!);
        return r;
      } catch (err) {
        console.warn(`[asks] ${taskId}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const held = await heldBack(read, packet.own.filter((w) => w.at >= since || w.weak), rule, q.step ? [q.step.replace(/\s+/g, " ").slice(0, 300)] : acts, { rule });
    return held === undefined ? "unread" : held ? "held" : undefined;
  };
}

/** A step to take on a permission of theirs, with nobody asked. */
export interface RuleStep<G> {
  /** The task it is for; absent: the partner's own turn, whose words are the ones it was just told. */
  taskId?: string;
  acts: readonly string[];
  q: StepAsked;
  /** What takes time before the permission is known (its words read, a service asked). */
  first?: () => Promise<unknown>;
  /** The permission that lets it go, looked up anew each time. */
  go: () => G | undefined;
}
/**
 * The one way through for a step that goes with nobody asked: the permission, then what they said about this very work,
 * then whether anything changed meanwhile. What comes back is checked once more (`holds`) right before the step; undefined: it asks.
 */
export function createByRule(o: { still: (taskId?: string) => Still; theirWord: ReturnType<typeof createTheirWord> }) {
  return async <G extends Parameters<ReturnType<typeof createTheirWord>>[2]>(a: RuleStep<G>): Promise<{ go: G; holds: () => boolean } | undefined> => {
    const still = o.still(a.taskId);
    await a.first?.();
    const go = a.go();
    if (!go || (a.taskId && (await o.theirWord(a.taskId, a.acts, go, a.q)))) return undefined;
    const holds = () => a.go()?.id === go.id && !still({ would: "go" });
    return holds() ? { go, holds } : undefined;
  };
}
export type ByRule = ReturnType<typeof createByRule>;
