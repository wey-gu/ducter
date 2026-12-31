// D1271: a piece of work's path (protocol/src/paths.ts): its milestones, read from the Log when somebody looks, then kept
// up by what comes. Nothing of it is written, and a start reads nothing for it.
import type { Bodies, EventKind, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import type { Milestone, MilestoneAbout, MilestoneKind, PathChange, PathNow } from "@ducter/protocol/src/paths.ts";
import { byTime } from "@ducter/protocol/src/paths.ts";
import { writeKind } from "./did.ts";
import { taskStream } from "./registry.ts";

/** A task of the work; `checks`: it looks at the work of another task that is in it too, so what it does is no step of the work's own. A review the person asked for is itself the work. */
export interface PathTask {
  taskId: string;
  checks?: boolean;
  /** One round of something that goes on: that it is done ends nothing. */
  round?: boolean;
}

/** What a task has to have done since it last said it was done, for "done" to be news again. */
const MAKES: ReadonlySet<MilestoneKind> = new Set(["begun", "pr_up", "changes_answered", "merged", "item_made", "closer"]);

/** On the task's own stream. */
const OWN: EventKind[] = ["task_open", "commits_made", "owned_news", "pieces", "until_try", "report", "connection_call"];
/** On a channel's stream, by the task they name. */
const SHARED: EventKind[] = ["decision", "decision_resolved", "source_write", "phone_call"];
const HEARD: ReadonlySet<string> = new Set([...OWN, ...SHARED]);

const cut = (s: string | undefined, n: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

interface PrState {
  up?: true;
  red?: true;
  merged?: true;
  released?: true;
  head?: string;
  /** Changes were asked for, on this head. */
  asked?: { head?: string };
}

/**
 * The path of one piece of work, one line of the Log at a time, in the Log's order: what each line adds. A path only
 * grows: what it said once it never takes back, so the path of a shorter Log begins the path of a longer one.
 */
export function pathFold(tasks: PathTask[]): (e: LogEvent) => Milestone[] {
  const of = new Map(tasks.map((t) => [t.taskId, t]));
  const prs = new Map<string, PrState>();
  const names = new Map<string, string>();
  const made = new Set<string>();
  const shown = new Set<string>();
  const best = new Map<string, number>();
  const questions = new Map<string, { taskId: string; name: string; site?: string }>();
  const settled = new Set<string>();
  const lastOf = new Map<string, MilestoneKind>();
  const saidDone = new Set<string>();
  let begun = false;
  let since = "";
  let upTo = 0;

  return (e) => {
    if (e.seq <= upTo || !HEARD.has(e.kind)) return [];
    upTo = e.seq;
    const b = e.body as { taskId?: string; decisionId?: string };
    const taskId = b.taskId ?? (e.kind === "decision_resolved" ? questions.get(b.decisionId ?? "")?.taskId : undefined);
    const task = taskId ? of.get(taskId) : undefined;
    if (!taskId || !task) return [];
    const out: Milestone[] = [];
    const add = (kind: MilestoneKind, about: MilestoneAbout, at = e.ts) => {
      out.push({ kind, at, seq: e.seq, taskId, about });
      lastOf.set(taskId, kind);
      if (!MAKES.has(kind)) return;
      saidDone.delete(taskId);
      begun = true; // commits were not always recorded: with something made already, the first one seen is not the first
    };

    switch (e.kind) {
      case "task_open": {
        since ||= e.ts;
        break;
      }
      case "commits_made": {
        if (task.checks || begun || !(e.body as Bodies["commits_made"]).commits.length) break;
        add("begun", { what: "task", ref: taskId });
        break;
      }
      case "owned_news": {
        const { pr, seen, facts } = e.body as Bodies["owned_news"];
        if (!seen?.state || seen.state === "not_ours" || seen.letGo) break;
        const p = prs.get(pr) ?? {};
        prs.set(pr, p);
        const about = { what: "pr" as const, ref: pr };
        if (!task.checks && seen.state === "open") {
          if (!p.up && !p.merged) {
            p.up = true;
            // One that was open before any of this began was taken over: opening it was no step of this work.
            const opened = seen.standing?.opened;
            const t = opened ? new Date(opened).toISOString() : e.ts;
            if (!opened || !since || t >= since) add("pr_up", about, t < e.ts ? t : e.ts);
          }
          const head = seen.head ?? seen.standing?.head;
          if (p.asked && head && p.asked.head && head !== p.asked.head) delete p.asked, add("changes_answered", about);
          const by = p.asked ? undefined : askedBy(facts);
          if (by !== undefined) (p.asked = { ...(head ? { head } : {}) }), add("changes_asked", { ...about, ...(by ? { by } : {}) });
          else if (p.asked && !p.asked.head && head) p.asked.head = head;
          const c = seen.standing?.checks;
          const failed = !!c?.failed.length || !!facts?.some((f) => f.kind === "ci_failed");
          if (failed && !p.red) (p.red = true), add("checks_failed", about);
          else if (!failed && p.red && c && c.total > 0 && !c.pending.length) delete p.red, add("checks_passed", about);
        }
        if (seen.state === "merged" && !p.merged) (p.merged = true), add("merged", about);
        if (seen.released && !p.released) (p.released = true), add("released", { ...about, tag: seen.released.tag, ...(seen.released.url ? { url: seen.released.url } : {}) });
        break;
      }
      case "pieces": {
        if (task.checks) break;
        for (const c of (e.body as Bodies["pieces"]).changes ?? []) {
          const id = `${taskId}/${c.id}`;
          if (c.name) names.set(id, c.name);
          if ((c.state !== "made" && c.state !== "closed") || made.has(id)) continue;
          made.add(id);
          const name = cut(names.get(id), 80);
          add("item_made", { what: "item", ref: c.id, ...(name ? { name } : {}) }, c.heard && c.heard < e.ts ? c.heard : e.ts);
        }
        break;
      }
      case "until_try": {
        const p = (e.body as Bodies["until_try"]).progress;
        if (task.checks || !p || p.done <= (best.get(taskId) ?? 0)) break;
        best.set(taskId, p.done);
        add("closer", { what: "goal", ref: taskId, n: p.done, of: p.total });
        break;
      }
      case "report": {
        if (task.checks) break;
        const r = e.body as Bodies["report"];
        const fresh = (r.media ?? []).filter((m) => !shown.has(m.id));
        for (const m of fresh) shown.add(m.id);
        // More pictures with nothing in between are the same step.
        if (fresh.length && lastOf.get(taskId) !== "shown") add("shown", { what: "file", ref: fresh[0]!.id, ...(fresh[0]!.name ? { name: cut(fresh[0]!.name, 80) } : {}), n: fresh.length });
        // Said again with nothing made in between, it is the same news.
        if (r.state === "done" && !task.round && !saidDone.has(taskId)) saidDone.add(taskId), add("done", { what: "task", ref: taskId });
        break;
      }
      case "decision": {
        const d = e.body as Bodies["decision"];
        questions.set(d.decisionId, { taskId, name: cut(d.question, 120), ...(d.checkout ? { site: d.checkout.site } : {}) });
        break;
      }
      case "decision_resolved": {
        const d = e.body as Bodies["decision_resolved"];
        const q = questions.get(d.decisionId);
        // Only the person's own answer: what Ducter settled, on their earlier words too, or time did, is no act of theirs.
        if (!q || settled.has(d.decisionId) || d.by !== "user") break;
        settled.add(d.decisionId);
        // D436: they paid on the page themselves, and said so.
        if (q.site && d.option === "go") add("outside", { what: "act", ref: d.decisionId, name: q.site, did: "paid" });
        else add("answered", { what: "question", ref: d.decisionId, ...(q.name ? { name: q.name } : {}) });
        break;
      }
      case "connection_call": {
        const c = e.body as Bodies["connection_call"];
        if (task.checks || c.op !== "write" || c.state !== "done" || c.undoOf) break;
        const k = writeKind(c.action, c.connection).kind;
        add("outside", { what: "act", ref: c.callId, name: c.connection, did: k === "sent" || k === "deleted" ? k : "changed", ...(c.link ? { url: c.link } : {}) });
        break;
      }
      case "source_write": {
        const w = e.body as Bodies["source_write"];
        if (task.checks || w.state !== "done" || w.by === "undo") break;
        add("outside", { what: "act", ref: String(e.seq), name: w.source, did: w.op === "comment" || w.op === "review" ? "sent" : "changed", ...(w.link ? { url: w.link } : {}) });
        break;
      }
      case "phone_call": {
        const c = e.body as Bodies["phone_call"];
        if (task.checks || c.state !== "done" || settled.has(c.callId)) break;
        settled.add(c.callId);
        add("outside", { what: "act", ref: c.callId, did: "called" });
        break;
      }
    }
    return out;
  };
}

/**
 * Who asked for changes, "" when it isn't known, undefined when nobody did. GitHub's own "request changes" can't be used on a
 * pull request by the account that opened it, nor is it by most bots: they leave notes on lines of the code instead.
 */
function askedBy(facts: Bodies["owned_news"]["facts"]): string | undefined {
  for (const f of facts ?? []) {
    if (f.kind === "changes") return f.by ?? "";
    if (f.kind !== "review" || !f.by) continue;
    // Lines from before D1271 don't say how many notes came with a review, only that its writer commented too.
    if (f.notes !== undefined ? f.notes > 0 : facts!.some((x) => x.kind === "comment" && x.by === f.by)) return f.by;
  }
  return undefined;
}

export const pathOf = (events: Iterable<LogEvent>, tasks: PathTask[]): Milestone[] => {
  const step = pathFold(tasks);
  const out: Milestone[] = [];
  for (const e of events) out.push(...step(e));
  return out;
};

const SENTENCE_MAX = 160;
/** The last whole sentence of what a task wrote, plain: no code, no marks, no list signs. */
export function lastSentence(text: string): string {
  const lines = text
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*+>]|#{1,6}|\d+[.)])\s+/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*`]+/g, "").trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l) && !l.startsWith("|"));
  const last = lines.at(-1) ?? "";
  const parts = last.split(/(?<=[。！？])|(?<=[.!?])\s+/u).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
  return cut(parts.at(-1), SENTENCE_MAX);
}

const wrote = (e: LogEvent): string => {
  const b = e.body as Bodies["task_event"];
  return e.kind === "task_event" && b.role === "assistant" && b.from !== "ducter" && b.text ? lastSentence(b.text) : "";
};

export interface PathAsk {
  id: string;
  tasks: string[];
}
export interface PathLook {
  /** What this window looks at from now on; what it looked at before and still does isn't sent again. */
  set(asks: PathAsk[]): void;
  stop(): void;
}
export interface Paths {
  look(send: (changes: PathChange[]) => void): PathLook;
  stop(): void;
}

/** What came is sent together, this long after the first of it. */
const SEND_AFTER_MS = 500;
/** How long one reading of new paths may hold the home. */
const SLICE_MS = 25;
/** How far back the last words of a task under way are looked for: its steps, newest first. */
const BACK = 80;

export function createPaths(o: { log: LogStore; /** The task whose work this one was opened to look at. */ checkOf: (taskId: string) => string | undefined; /** One round of a routine or an Auto. */ round: (taskId: string) => boolean; working: (taskId: string) => boolean; setTimer?: (fn: () => void, ms: number) => unknown }): Paths {
  const { log } = o;
  const later = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  let stopped = false;

  // Questions, writes to a to-do's app and phone calls lie on the channels, not with their task: read once, at the first look.
  let shared: Map<string, LogEvent[]> | undefined;
  const taskOfDecision = new Map<string, string>();
  const keep = (e: LogEvent) => {
    const b = e.body as { taskId?: string; decisionId?: string };
    if (e.kind === "decision" && b.taskId) taskOfDecision.set(b.decisionId!, b.taskId);
    const id = b.taskId ?? taskOfDecision.get(b.decisionId ?? "");
    if (!id) return;
    // A question's body can be long and little of it is used.
    const d = e.body as Bodies["decision"];
    const slim = e.kind === "decision" ? ({ ...e, body: { decisionId: d.decisionId, taskId: id, question: cut(d.question, 120), ...(d.checkout ? { checkout: { site: d.checkout.site } } : {}) } } as unknown as LogEvent) : e;
    shared!.set(id, [...(shared!.get(id) ?? []), slim]);
  };
  const all = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER };
  const sharedNow = () => {
    if (shared) return shared;
    shared = new Map();
    for (const e of log.read({ ...all, kinds: SHARED })) keep(e);
    return shared;
  };

  /** What each task under way said last; only of tasks somebody looks at. */
  const said = new Map<string, PathNow | undefined>();
  const saidBy = (taskId: string): PathNow | undefined => {
    if (!o.working(taskId)) return undefined;
    if (!said.has(taskId)) {
      let last: PathNow | undefined;
      for (const e of log.read({ stream: taskStream(taskId), kinds: ["task_event"], limit: BACK })) {
        const text = wrote(e);
        if (text) last = { taskId, text, at: e.ts };
      }
      said.set(taskId, last);
    }
    return said.get(taskId);
  };

  interface Kept {
    tasks: string[];
    /** Which of them check others' work, as it was read. */
    as: string;
    step: (e: LogEvent) => Milestone[];
    miles: Milestone[];
  }
  // One per set of tasks, however many windows look; let go when none does.
  const kept = new Map<string, Kept>();
  const keyOf = (tasks: string[]) => [...tasks].sort().join(" ");
  const checksIn = (taskId: string, tasks: string[]) => {
    const work = o.checkOf(taskId);
    return !!work && work !== taskId && tasks.includes(work);
  };
  const asOf = (tasks: string[]) => tasks.filter((t) => checksIn(t, tasks)).join(" ");
  const readPath = (tasks: string[]): Kept => {
    const events = tasks.flatMap((id) => [...log.read({ ...all, stream: taskStream(id), kinds: OWN }), ...(sharedNow().get(id) ?? [])]).sort((a, b) => a.seq - b.seq);
    const step = pathFold(tasks.map((taskId) => ({ taskId, checks: checksIn(taskId, tasks), round: o.round(taskId) })));
    return { tasks, as: asOf(tasks), step, miles: events.flatMap(step) };
  };
  const pathNow = (tasks: string[]): Kept => {
    const key = keyOf(tasks);
    const had = kept.get(key);
    // It turned out that one of them checks another's work: read again, with that known.
    if (had && had.as === asOf(tasks)) return had;
    const k = readPath(tasks);
    kept.set(key, k);
    return k;
  };

  interface Window {
    send: (changes: PathChange[]) => void;
    asks: Map<string, { tasks: string[]; of?: Kept; n: number; now: string }>;
  }
  const windows = new Set<Window>();
  const forget = () => {
    const seen = new Set<string>();
    const ids = new Set<string>();
    for (const w of windows) for (const a of w.asks.values()) seen.add(keyOf(a.tasks)), a.tasks.forEach((t) => ids.add(t));
    for (const k of kept.keys()) if (!seen.has(k)) kept.delete(k);
    for (const id of said.keys()) if (!ids.has(id)) said.delete(id);
  };

  const tell = (w: Window) => {
    const out: PathChange[] = [];
    const began = performance.now();
    for (const [id, a] of w.asks) {
      // Paths nobody has read yet are read a few at a time: the rest of the home goes on in between.
      if (out.length && !kept.has(keyOf(a.tasks)) && performance.now() - began > SLICE_MS) {
        later(() => stopped || !windows.has(w) || tell(w), 0);
        break;
      }
      const k = pathNow(a.tasks);
      const whole = a.of !== k;
      const add = whole ? byTime(k.miles) : k.miles.slice(a.n);
      a.of = k;
      a.n = k.miles.length;
      let now: PathNow | undefined;
      for (const t of a.tasks) {
        const s = checksIn(t, a.tasks) ? undefined : saidBy(t);
        if (s && (!now || s.at > now.at)) now = s;
      }
      const text = now ? `${now.at} ${now.text}` : "";
      const moved = text !== a.now;
      a.now = text;
      if (whole || add.length || moved) out.push({ id, ...(whole ? { whole: true as const } : {}), ...(whole || add.length ? { add } : {}), ...(moved ? { now: now ?? null } : {}) });
    }
    if (out.length) w.send(out);
  };

  let due = false;
  const soon = () => {
    if (due || !windows.size) return;
    due = true;
    later(() => {
      due = false;
      if (!stopped) for (const w of windows) tell(w);
    }, SEND_AFTER_MS);
  };

  const off = log.subscribe((e) => {
    if (shared && (SHARED as string[]).includes(e.kind)) keep(e);
    if (!windows.size) return;
    if (e.kind === "task_event") {
      const { taskId } = e.body as Bodies["task_event"];
      if (!said.has(taskId)) return;
      const text = wrote(e);
      if (text) said.set(taskId, { taskId, text, at: e.ts }), soon();
      return;
    }
    if (e.kind === "task_state" || e.kind === "task_named") return soon();
    if (!HEARD.has(e.kind) || (e.kind === "connection_call" && !e.stream.startsWith("task:"))) return;
    let grew = false;
    for (const k of kept.values()) {
      const add = k.step(e);
      if (add.length) k.miles.push(...add), (grew = true);
    }
    if (grew) soon();
  });

  return {
    look(send) {
      const w: Window = { send, asks: new Map() };
      return {
        set(asks) {
          const was = w.asks;
          w.asks = new Map();
          for (const a of asks) {
            const tasks = [...new Set(a.tasks)];
            const old = was.get(a.id);
            w.asks.set(a.id, old && keyOf(old.tasks) === keyOf(tasks) ? old : { tasks, n: 0, now: "" });
          }
          if (w.asks.size) windows.add(w);
          else windows.delete(w);
          forget();
          tell(w);
        },
        stop() {
          windows.delete(w);
          forget();
        },
      };
    },
    stop() {
      stopped = true;
      off();
      windows.clear();
      kept.clear();
    },
  };
}
