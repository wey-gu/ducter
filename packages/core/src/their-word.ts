// D1282: a step Ducter takes at a door that asks nobody (open_pr, one Auto's reviewed pull requests) goes by a
// permission kept earlier. What the person said or tapped about this very work since counts for more, as it does at the
// asking door, by the same words and the same reading: a question about the step that waits for them, a Not now on it,
// and a line of theirs that holds it back. What can't be read holds it too. Nothing said, nothing read.
import type { Bodies, StandingView } from "@ducter/protocol";
import type { AskReadBody } from "@ducter/protocol/src/ask-read.ts";
import { askPacket, heldBack, lastWord, type AskWords, type AskWordsDeps } from "./ask-gate.ts";
import { plainAsk } from "./decisions.ts";
import type { ListHeld } from "@ducter/protocol/src/write-list.ts";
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
export interface StepAsked {
  question: string;
  does: string;
  step?: string;
  /** It is one single thing, so their last word about it decides; else any line that puts something off holds. */
  one?: true;
  /** Whether a card of this task (of Ducter's own making: a review, a write, files) asked about this very thing. */
  same?: (d: Bodies["decision"]) => boolean;
  /** Kept with the thing itself: when they tapped Not now on it, when they last let it go. */
  left?: string;
  went?: string;
  /** When the round it comes from began, in a task that works in rounds. */
  round?: string;
}

/** What stands against taking these acts for this task on the permission `by`; undefined: nothing. */
export function createTheirWord(o: TheirWordDeps) {
  const { log } = o;
  /** The same words against the same step aren't read twice. */
  const answered = new Map<string, string>();
  /** from: with no task yet, only what they said after this place in the Log. */
  return async (taskId: string | undefined, acts: readonly string[], by: Pick<StandingView, "id" | "text" | "createdAt" | "by" | "taskId">, q: StepAsked, from = 0): Promise<TheirWord | undefined> => {
    const own = (d: Bodies["decision"]) => !!q.same?.(d);
    const reads = new Map((!taskId ? [] : log.read({ stream: "asks", kinds: ["ask_read"], text: taskId, limit: Number.MAX_SAFE_INTEGER })).map((e) => [(e.body as AskReadBody).id, e]));
    const hits = (x: readonly string[] | undefined) => !!x?.some((a) => acts.includes(a));
    /** By what a yes to it was read to do, never by the step its task named; not read, it may be about this. */
    const about = (d: Bodies["decision"]) => ((r) => (r?.acts ? hits(r.acts) : plainAsk(d)))(reads.get(d.askRead ?? "")?.body as AskReadBody | undefined);
    const cards = new Map((!taskId ? [] : log.read({ kinds: ["decision"], text: taskId, limit: Number.MAX_SAFE_INTEGER })).flatMap((e) => ((d) => ((d.taskId ?? d.src?.taskId) === taskId && (own(d) || about(d)) ? [[d.decisionId, e] as const] : []))(e.body as Bodies["decision"])));
    const first = Math.min(...[...cards.values()].map((e) => e.seq));
    const answers = cards.size ? log.read({ kinds: ["decision_resolved"], fromSeq: first, limit: Number.MAX_SAFE_INTEGER }).filter((e) => cards.has((e.body as Bodies["decision_resolved"]).decisionId)) : [];
    const closed = new Set(answers.map((e) => (e.body as Bodies["decision_resolved"]).decisionId));
    const cardOf = (id: string) => cards.get(id)!.body as Bodies["decision"];
    if ([...cards.keys()].some((id) => !closed.has(id) && !own(cardOf(id)))) return "open";
    const tied = !!taskId && (!!by.taskId || !!o.loop?.(taskId));
    /** Against the step, any act in common counts; for it, only what lets all of it go. Opening a pull request pushes its branch. */
    const whole = (b: AskReadBody | undefined) => acts.every((a) => b?.acts?.includes(a) || (a === "push_own_branch" && b?.acts?.includes("open_pr")));
    const readOf = (id: string) => reads.get((cards.get(id)!.body as Bodies["decision"]).askRead ?? "")?.body as AskReadBody | undefined;
    // The newest thing that settled the step itself: a Go of theirs, their words read as one, or this task's own permission.
    const went = [
      ...answers.filter((e) => ((b) => b.option === "go" && (own(cardOf(b.decisionId)) || whole(readOf(b.decisionId))))(e.body as Bodies["decision_resolved"])),
      ...[...reads.values()].filter((e) => ((b) => b.taskId === taskId && (b.would === "go" || (b.would === "answer" && !b.no)) && whole(b))(e.body as AskReadBody)),
    ].map((e) => e.ts);
    const since = [...went, ...(q.went ? [q.went] : []), ...(tied ? [by.createdAt] : [])].sort().at(-1) ?? "";
    // A Not now on this very thing stands until they let that go: a permission for more, however new, says nothing of it.
    const nos = answers.filter((e) => ((b) => b.option === "hold" && b.by === "user" && !b.settled)(e.body as Bodies["decision_resolved"]));
    const mine = [...answers.filter((e) => ((b) => b.option === "go" && own(cardOf(b.decisionId)))(e.body as Bodies["decision_resolved"])).map((e) => e.ts), ...(q.went ? [q.went] : [])].sort().at(-1) ?? "";
    /** A Go on something else of the same kind (another comment) says nothing of one single thing. */
    const after = q.one ? [mine, ...(tied ? [by.createdAt] : [])].sort().at(-1)! : since;
    const left = [...nos.filter((e) => own(cardOf((e.body as Bodies["decision_resolved"]).decisionId)) && e.ts >= mine).map((e) => e.ts), ...(q.left && q.left >= mine ? [q.left] : [])].sort().at(-1);
    if (nos.some((e) => !own(cardOf((e.body as Bodies["decision_resolved"]).decisionId)) && e.ts >= since) || (left && !(q.one && q.step))) return "left";
    const body: Bodies["decision"] = { decisionId: "-", ...(taskId ? { taskId } : {}), question: q.question, goLabel: q.does, defaultOption: "hold", reversible: false };
    const { packet, facts } = await askPacket(o, { body, persona: !taskId ? "default" : log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.persona ?? "default", before: log.head() + 1, at: new Date(o.now?.() ?? Date.now()).toISOString() });
    if (facts.missing || facts.unread) return "unread";
    const rule: AskWords = { id: `rule:${by.id}`, at: by.createdAt, text: by.by === "tap" ? "" : by.text, ...(tied ? { tied: true as const } : {}) };
    const ask = o.ask();
    /** What was read here for the first time: kept only when it could be used. */
    const fresh = new Map<string, string>();
    const read = async (p: string) => {
      const was = answered.get(p);
      if (was) return was;
      try {
        const r = (await ask?.(p))?.text;
        if (r) fresh.set(p, r);
        return r;
      } catch (err) {
        console.warn(`[asks] ${taskId}: ${(err as Error).message}`);
        return undefined;
      }
    };
    const words = packet.own.filter((w) => (from ? Number(/^log:(\d+)/.exec(w.id)?.[1] ?? 0) > from : left ? w.at > left : w.at >= after || w.weak)).map((w) => (q.round && w.at <= q.round ? { ...w, earlier: true as const } : w));
    const step = q.step?.replace(/\s+/g, " ").slice(0, 4000);
    const keeps = (): void => {
      for (const [p, r] of fresh) answered.set(p, r), answered.size > 200 && answered.delete(answered.keys().next().value!);
    };
    if (q.one && step) {
      const last = await lastWord(read, words, rule, step);
      if (last) keeps();
      return !last ? "unread" : last === "wait" ? "held" : left && last !== "go" ? "left" : undefined;
    }
    const held = await heldBack(read, words, rule, step ? [step] : acts, { rule });
    if (held !== undefined) keeps();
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
  /** It comes as the task ends, so a task that is done isn't over for it; stopped or dropped, it is. */
  afterDone?: true;
}
/** How often what they say meanwhile is read anew before it asks after all. */
const AGAIN = 3;
/**
 * The one way through for a step that goes with nobody asked: the permission, then what they said about this very work,
 * then whether anything changed meanwhile; words that came meanwhile are read too. Undefined: it asks. What comes back is
 * checked right before the step: `holds`, at once, or `yet`, which reads what they said since; where that says no, `why`.
 */
export function createByRule(o: { still: (taskId?: string, afterDone?: true) => Still; theirWord: ReturnType<typeof createTheirWord>; head: () => number }) {
  return async <G extends Parameters<ReturnType<typeof createTheirWord>>[2]>(a: RuleStep<G>): Promise<{ go: G; holds: () => boolean; yet: () => Promise<boolean>; why: () => ListHeld } | undefined> => {
    const from = a.taskId ? 0 : o.head();
    let first = a.first;
    let why: ListHeld = "said";
    const look = async (): Promise<{ go: G; holds: () => boolean } | undefined> => {
      for (let n = 0; n < AGAIN; n++) {
        const still = o.still(a.taskId, a.afterDone);
        await first?.();
        first = undefined;
        const go = a.go();
        const word = go && (a.taskId || o.head() > from) ? await o.theirWord(a.taskId, a.acts, go, a.q, from) : undefined;
        why = still({ would: "go" }) === "ended" ? "stopped" : word === "unread" ? "unread" : "said";
        if (!go || word) return undefined;
        const holds = () => a.go()?.id === go.id && !still({ would: "go" });
        if (holds()) return { go, holds };
        if (still({ would: "go" }) !== "moved") return undefined;
      }
      return undefined;
    };
    let now = await look();
    return now && { go: now.go, holds: () => !!now?.holds(), yet: async () => !!now && (now.holds() || !!(now = await look())), why: () => why };
  };
}
export type ByRule = ReturnType<typeof createByRule>;
