// D1214: work that isn't finished never rests without a next step and someone who takes it.
//
// hel, 2026-12-25..28 (research/337): tasks said done with a pull request open that only waited for the
// person's yes, and asked nobody; a task woke itself every few minutes to look at a pull request Ducter
// already watches for it. Each piece worked as built and none looked at where the work stands.
//
// When a task that still holds open work stops, one cheap reading (next-ask.ts) says what comes next and
// whose step it is, once for the same facts. Then:
//   its own      it is told to carry on; a finished piece that only has to go out goes first, alone
//   the person's it is told to ask them now (its own question, so every card, gate and mark stays as it is)
//   another's    nothing is said: what the pull request brings wakes it (owned.ts), and its own timer
//                that would only look again is held (quiet-wait.ts)
//   nobody's     nothing is said: its report said it
// The task knows more than the reading: it may find it wrong and stop again. Told twice with nothing
// moved, the partner looks. Nothing here gives a permission, asks to end or pause anything, or passes one
// task's words to another.
import type { Bodies, LangTag, LogEvent, OwnedStanding } from "@ducter/protocol";
import { fill, words } from "@ducter/protocol";
import type { LogStore, Runner } from "@ducter/protocol/src/internal.ts";
import { realClock, type Clock } from "./clock.ts";
import { langOfText } from "./lang.ts";
import { prStands, type NextAsk, type NextFacts, type NextRead } from "./next-ask.ts";
import type { CoreRegistry } from "./registry.ts";

/** Most stops go on by themselves within seconds (words that waited, a check that came): those are never read. */
export const SETTLE_MS = 30_000;
/** One task is read at most this often; what changed meanwhile is read then. */
export const AGAIN_MS = 10 * 60_000;
/** Told this often with nothing moved: the partner looks. */
export const HEARD_MAX = 2;

export interface NextStepDeps {
  log: LogStore;
  tasks: Pick<CoreRegistry, "get" | "pendingDecisions">;
  runner: () => Pick<Runner, "send"> | undefined;
  clock?: Clock;
  /** The open pull requests it looks after, as last seen. */
  prs: (taskId: string) => { ref: string; standing?: OwnedStanding }[];
  /** Other live tasks on that pull request. */
  onPr: (ref: string) => string[];
  /** What it is set to be woken for. */
  waits: (taskId: string) => { kind: string; reason: string; limit?: boolean; /** When its own timer comes. */ at?: string }[];
  said: (taskId: string) => { at: string; text: string; seq: number }[];
  /** Commits and files only in its own working copy; undefined: none of its own, or its computer can't say. */
  local?: (taskId: string) => Promise<NextFacts["local"] | undefined>;
  /** Something else already decides its next turn: a goal, a pause, the person in it. */
  held?: (taskId: string) => boolean;
  /** A round of an Auto's own clock: whether it goes on is that clock's (D1115). */
  round?: (taskId: string) => boolean;
}

export interface NextSteps {
  setAsk(a: NextAsk | undefined): void;
  /** The facts of a task's record now, for whoever reads it (a stop, a done report). */
  facts(taskId: string): Promise<NextFacts | undefined>;
  /** One reading of a task as it stands: the same facts are read once, whoever asks. more: what its caller knows better. */
  read(taskId: string, more?: Partial<NextFacts>): Promise<NextRead | undefined>;
  /** Every step left is another's, and news Ducter watches for will say it came: its own timer adds nothing. */
  waitsElsewhere(taskId: string): boolean;
  stop(): void;
}

const W = {
  zh: {
    head: "Ducter 看了一遍这件事的记录：还没到用户要的结果。",
    ready: "有一块已经做完、只差送出去：{what}。先单独把它送出去，别等其他改动；在你本来就能做的范围内做，不让你做的就问用户。",
    own: "下一步在你手里，也没有别的在等：{what}。现在接着做。",
    person: "有一步只有用户能做，现在就可以做了：{what}。还没问过的话，现在用 report_to_main 报 needs_input 问一个问题：说清已经做好了什么、点了 Go 会发生什么，带上链接。其他能做的照常做。",
    tail: "这是照记录读出来的，可能不准。要是用户已经答过或说过先放着，或者事情不是这样，就照实际情况来，不用解释，也不用为这条再报一次。",
  },
  en: {
    head: "Ducter read the record of this work: it hasn't reached what the user asked for.",
    ready: "One piece is finished and only has to go out: {what}. Send it on its own first, before your other changes; do it within what you may already do, and ask the user where you may not.",
    own: "The next step is yours and nothing is being waited for: {what}. Carry on with it now.",
    person: "One step only the user can take, and it is ready for them: {what}. If you haven't asked, ask now with report_to_main needs_input, one question: what is done, what Go will do, and the link. Go on with whatever else you can do.",
    tail: "This was read from the record and may be off. If the user already answered or said to leave it, or things stand otherwise, go by how they stand; no need to explain or to report again for this.",
  },
};

/** What the task hears, or undefined when nothing is left to say to it. */
export function nextWords(r: NextRead, may: { own: boolean; person: boolean }, lang: LangTag): string | undefined {
  const w = words(W, lang);
  const ready = r.steps.find((s) => s.who === "own" && s.ready);
  const own = ready ?? (may.own ? r.steps.find((s) => s.who === "own") : undefined);
  const person = may.person ? r.steps.find((s) => s.who === "person") : undefined;
  if (!own && !person) return undefined;
  return [w.head, ...(own ? [fill(own.ready ? w.ready : w.own, { what: own.what })] : []), ...(person ? [fill(w.person, { what: person.what })] : []), w.tail].join("\n");
}

const AT_WORK = new Set(["working", "queued"]);
const OVER = new Set(["dropped", "superseded", "failed"]);
const ALL = Number.MAX_SAFE_INTEGER;

export function createNextSteps(o: NextStepDeps): NextSteps {
  const { log, tasks } = o;
  const clock = o.clock ?? realClock;
  let ask: NextAsk | undefined;
  let stopped = false;
  /** Each task's last reading, and how often it was told since something moved. */
  interface Last { key: string; at: number; read: NextRead; told: number; world: string; /** The world it was told to ask the person under, and the one the partner was told of. */ asked?: string; stuck?: string }
  const last = new Map<string, Last>();
  const reading = new Map<string, { key: string; got: Promise<NextRead | undefined> }>();
  const timers = new Map<string, unknown>();
  const wasAtWork = new Map<string, boolean>();

  const lastReport = (taskId: string) => log.read({ stream: `task:${taskId}`, kinds: ["report"], limit: 3 });
  /** What moved outside: the pull requests and the person's words. A new report of the same thing is no move. */
  const worldOf = (taskId: string) =>
    JSON.stringify([
      o.prs(taskId).map(({ ref, standing: s }) => [ref, s?.head, !!s?.draft, s?.merge === "dirty", s?.changes?.length ?? 0, s?.approvedBy ?? [], s?.checks?.failed ?? [], (s?.checks?.pending ?? []).length > 0]).sort(),
      o.said(taskId).reduce((n, x) => Math.max(n, x.seq), 0),
    ]);
  const keyOf = (taskId: string) => `${worldOf(taskId)} ${lastReport(taskId).at(-1)?.seq ?? 0} ${[...new Set(o.waits(taskId).map((w) => w.kind))].sort().join()}`;

  async function facts(taskId: string): Promise<NextFacts | undefined> {
    const c = tasks.get(taskId);
    if (!c) return undefined;
    const stream = `task:${taskId}`;
    const reports = lastReport(taskId);
    const open = log.read({ stream, kinds: ["task_open"], limit: 1 })[0]?.body as Bodies["task_open"] | undefined;
    const prs = o.prs(taskId);
    const asked = new Map<string, string>();
    const answers: NonNullable<NextFacts["answers"]> = [];
    for (const e of log.read({ stream: "channel", kinds: ["decision", "decision_resolved"], text: taskId, limit: ALL })) {
      if (e.kind === "decision" && (e.body as Bodies["decision"]).taskId === taskId) asked.set((e.body as Bodies["decision"]).decisionId, (e.body as Bodies["decision"]).question);
    }
    if (asked.size)
      for (const e of log.read({ stream: "channel", kinds: ["decision_resolved"], limit: 2000 })) {
        const b = e.body as Bodies["decision_resolved"];
        const q = asked.get(b.decisionId);
        if (q) answers.push({ at: e.ts.slice(0, 16), asked: q, answer: `${b.option}${b.text ? `: ${b.text}` : ""}${b.by === "user" ? "" : ` (${b.by}, not the person)`}` });
      }
    const others = prs.flatMap(({ ref }) => o.onPr(ref).filter((id) => id !== taskId).map((id) => ({ id, pr: ref, title: tasks.get(id)?.title ?? id, state: tasks.get(id)?.attention ?? "" })));
    const local = await o.local?.(taskId).catch(() => undefined);
    return {
      title: c.title,
      asked: open?.brief ?? c.title,
      said: o.said(taskId).slice(-4).map(({ at, text }) => ({ at: at.slice(0, 16), text })),
      ...(answers.length ? { answers: answers.slice(-3) } : {}),
      reports: reports.map((e) => ({ at: e.ts.slice(0, 16), state: (e.body as Bodies["report"]).state, text: (e.body as Bodies["report"]).summary })),
      prs: prs.map((p) => ({ ref: p.ref, stands: prStands(p.standing) })),
      ...(local ? { local } : {}),
      ...(others.length ? { others } : {}),
      waits: o.waits(taskId).map((w) => `${w.kind}: ${w.reason}`),
    };
  }

  function read(taskId: string, had?: NextFacts): Promise<NextRead | undefined> {
    const key = keyOf(taskId);
    const l = last.get(taskId);
    if (l?.key === key) return Promise.resolve(l.read);
    const now = reading.get(taskId);
    if (now?.key === key) return now.got;
    const a = ask;
    if (!a) return Promise.resolve(undefined);
    const got = (async () => {
      const f = had ?? (await facts(taskId));
      if (!f?.reports.length) return undefined;
      const r = await a(f);
      const world = worldOf(taskId);
      const before = last.get(taskId);
      last.set(taskId, { key, at: clock.now(), read: r, told: before?.world === world ? before.told : 0, world, ...(before?.asked ? { asked: before.asked } : {}), ...(before?.stuck ? { stuck: before.stuck } : {}) });
      return r;
    })().catch(() => undefined); // no answer: the next stop is read
    const entry = { key, got };
    reading.set(taskId, entry);
    void got.finally(() => reading.get(taskId) === entry && reading.delete(taskId));
    return got;
  }

  /** Whether it stopped with work still open, and nobody else decides its next turn. */
  const rests = (taskId: string): boolean => {
    const c = tasks.get(taskId);
    if (!c || OVER.has(c.attention) || c.attention === "needs_you" || (c.residency === "hot" && AT_WORK.has(c.attention)) || AT_WORK.has(c.attention)) return false;
    if (tasks.pendingDecisions(taskId).length || o.held?.(taskId)) return false;
    return !o.waits(taskId).some((w) => w.limit); // its agent's limit: nothing can move before it
  };

  const plan = (taskId: string, ms: number) => {
    clock.clearTimeout(timers.get(taskId));
    const t = clock.setTimeout(() => {
      timers.delete(taskId);
      void look(taskId).catch((err) => console.warn(`[next] ${taskId}: ${(err as Error).message}`));
    }, ms);
    (t as { unref?: () => void } | undefined)?.unref?.();
    timers.set(taskId, t);
  };

  async function look(taskId: string): Promise<void> {
    if (stopped || !ask || !rests(taskId)) return;
    const l = last.get(taskId);
    const key = keyOf(taskId);
    const report = lastReport(taskId).at(-1);
    if (!report || l?.key === key) return;
    const due = l ? l.at + AGAIN_MS - clock.now() : 0;
    if (due > 0) return plan(taskId, due);
    const waits = o.waits(taskId);
    const f = await facts(taskId);
    // Open work, from facts: a pull request, a wait, commits nobody has, or a report that isn't done.
    if (!f || !(f.prs.length || waits.length || f.local?.unpushed || (report.body as Bodies["report"]).state !== "done")) return;
    const r = await read(taskId, f);
    // Whatever happened while it was read wins.
    if (!r || stopped || !rests(taskId) || keyOf(taskId) !== key) return;
    const now = last.get(taskId)!;
    // Nothing wakes it soon: only its own timer, a while off. A check or an event it set is a wait of its own making.
    const free = waits.every((w) => w.kind === "timer" && !!w.at && Date.parse(w.at) - clock.now() > AGAIN_MS);
    const person = r.steps.some((s) => s.who === "person");
    const again = person && now.asked === now.world; // told to ask, and it stopped without asking
    const text = nextWords(r, { own: free && !r.standing && !o.round?.(taskId), person: person && !again }, langOfText((report.body as Bodies["report"]).summary));
    const tell = (text ? now.told >= HEARD_MAX : again) && now.stuck !== now.world;
    const said = text && now.told < HEARD_MAX ? (person && !again ? "person" : "own") : undefined;
    if (said) now.told++;
    if (said === "person") now.asked = now.world;
    if (tell) now.stuck = now.world;
    const c = tasks.get(taskId);
    log.append({ stream: `task:${taskId}`, origin: "system", kind: "next_step", body: { taskId, key, steps: r.steps, ...(r.standing ? { standing: true } : {}), ...(said ? { said } : {}), ...(tell ? { stuck: true } : {}) }, ...(c?.persona ? { persona: c.persona } : {}) } as never);
    if (said) await o.runner()?.send(taskId, text!, "queue", "ducter").catch((err) => console.warn(`[next] could not tell ${taskId}: ${(err as Error).message}`));
  }

  const onEvent = (e: LogEvent) => {
    if (e.kind !== "task_state") return;
    const b = e.body as Bodies["task_state"];
    const was = wasAtWork.get(b.taskId);
    const at = AT_WORK.has(b.attention);
    wasAtWork.set(b.taskId, at);
    if (at) {
      clock.clearTimeout(timers.get(b.taskId));
      timers.delete(b.taskId);
    } else if (was && ask) plan(b.taskId, SETTLE_MS);
  };
  // What was read before a restart isn't read, or said, again.
  for (const e of log.read({ fromSeq: 0, limit: ALL, kinds: ["next_step"] })) {
    const b = e.body as Bodies["next_step"];
    const world = b.key.slice(0, b.key.lastIndexOf("] ") + 1);
    const p = last.get(b.taskId);
    const told = (p?.world === world ? p.told : 0) + (b.said ? 1 : 0);
    last.set(b.taskId, { key: b.key, at: Date.parse(e.ts), read: { steps: b.steps, ...(b.standing ? { standing: true } : {}) }, told, world, ...(b.said === "person" ? { asked: world } : p?.asked ? { asked: p.asked } : {}), ...(b.stuck ? { stuck: world } : p?.stuck ? { stuck: p.stuck } : {}) });
  }
  const unsubscribe = log.subscribe(onEvent);

  return {
    setAsk(a) {
      ask = a;
    },
    facts,
    read: async (taskId, more) => (more ? ((f) => f && read(taskId, { ...f, ...more }))(await facts(taskId)) : read(taskId)),
    waitsElsewhere(taskId) {
      const l = last.get(taskId);
      if (!l || l.read.standing || !l.read.steps.length || l.world !== worldOf(taskId)) return false;
      const open = new Set(o.prs(taskId).map((p) => p.ref.toLowerCase()));
      return l.read.steps.every((s) => (s.who === "agent" || s.who === "outside") && !!s.pr && open.has(s.pr.toLowerCase()));
    },
    stop() {
      stopped = true;
      unsubscribe();
      for (const t of timers.values()) clock.clearTimeout(t);
    },
  };
}
