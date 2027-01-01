// D1302: one task's own branch and pull request, let go by the person's tap on its card. A task that carries outside
// words (D780) asks before it pushes; on that card stands a second choice, kept for that one task: from then on Ducter
// pushes its branch and opens and updates its pull request as it asks, with no new card. The gate stays: the task still
// can't push, Ducter takes each step itself.
//
// What the person said yes to was the task as it was: this branch, this repository, these outside words. So it ends
// with anything that changes that, read from the Log each time it is used and after every restart: words from outside
// that came in since the card (broughtIn), another target, another kind of outside words, a Hold or a Stop of theirs, the
// task put down. Words of their own don't end it: whether one of them holds a step is read at the step (ask-door.ts).
import { forOneTask, namesAnotherAct, type AlwaysAsk, type Bodies, type LogEvent, type StandingAction, type StandingView, type TaskCard } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { githubNames } from "./goals.ts";
import { onCard, sameTarget, targetOf, whereIt } from "./go-stands.ts";
import type { StandingStore } from "./standing.ts";

const ALL = Number.MAX_SAFE_INTEGER;
type Question = Bodies["report"]["questions"][number];
/** What the runner says to a task by itself, out of that task's own record. */
const ITS_OWN: ReadonlySet<unknown> = new Set(["nudge", "goes_on", "background", "failed", "brief", "compact", "next"]);

/**
 * Whether a line put into a task may bring somebody else's words. It names what is known to bring none and takes
 * everything else for one that does: a door added later ends the permission until its sender says otherwise.
 */
export function broughtIn(b: Bodies["task_event"]): boolean {
  if (b.role !== "user") return false;
  const raw = b.raw as { cause?: unknown; outside?: unknown } | undefined;
  if (typeof raw?.outside === "boolean") return raw.outside;
  if (b.from === "user") return false; // typed by the person
  return !((b.from === "runner" || b.from === "ducter") && ITS_OWN.has(raw?.cause));
}

/** A step this lets go: what Ducter may do on it, where, and since when. */
export interface TaskGoes {
  id: string;
  text: string;
  /** The tap. */
  at: string;
  repo: string;
  acts: readonly string[];
  /** For a comment or a rerun: the pull requests it is good for. */
  only?: readonly string[];
}

export interface TaskGo {
  /** The second choice a marked task's card carries; undefined: it is asked each time. */
  offer(d: Bodies["decision"]): AlwaysAsk | undefined;
  /** Their tap on that card: kept. */
  keep(d: Bodies["decision"], at: string, label: string): StandingView | undefined;
  /** The one that lets this question's step go, now. */
  of(taskId: string, q: Question): TaskGoes | undefined;
  stop(): void;
}

const STEPS: Partial<Record<StandingAction, readonly string[]>> = { branch_push: ["push_own_branch"], pr_open: ["open_pr", "push_own_branch"], pr_comment: ["progress_comment"], ci_rerun: ["rerun_ci"] };

export function createTaskGo(o: {
  log: LogStore;
  standing: StandingStore;
  tasks: { get(taskId: string): TaskCard | undefined; stoppedAt(taskId: string): number };
  decisions: { get(id: string): Bodies["decision"] | undefined; resolution(id: string): Bodies["decision_resolved"] | undefined; seqsOf(id: string): number[] };
  /** Its own pull requests, `owner/repo#n`. */
  owned: (taskId: string) => readonly string[];
  /** Nothing here goes without the reading at the door. */
  on: () => boolean;
}): TaskGo {
  const { log, standing, tasks, decisions } = o;
  const from = (taskId: string) => tasks.get(taskId)?.untrusted?.from ?? [];

  /** What ended it, or nothing. Whatever can't be read has ended it. */
  const ended = (s: StandingView): boolean => {
    const d = decisions.get(s.card!);
    const taskId = s.taskId!;
    const r = decisions.resolution(s.card!);
    const asked = decisions.seqsOf(s.card!)[0];
    // No Go of theirs on its card (Ducter stopped between the two): it was never given.
    if (!d?.untrusted || d.taskId !== taskId || asked === undefined || r?.option !== "go" || r.by !== "user" || !r.always || r.standing !== s.id) return true;
    if (from(taskId).some((k) => !d.untrusted!.from.includes(k))) return true;
    if (tasks.stoppedAt(taskId) > asked) return true;
    const since = { stream: `task:${taskId}`, fromSeq: asked + 1, limit: ALL };
    if (log.read({ ...since, kinds: ["task_event"], lines: true }).some((e) => broughtIn(e.body as Bodies["task_event"]))) return true;
    if (log.read({ ...since, kinds: ["task_state"] }).some((e) => ["dropped", "superseded"].includes((e.body as Bodies["task_state"]).attention))) return true;
    const opens = log.read({ stream: `task:${taskId}`, kinds: ["task_open"], fromSeq: 0, limit: ALL }) as LogEvent<"task_open">[];
    const then = opens.findLast((e) => e.seq < asked);
    if (!then || opens.some((e) => e.seq > asked && whereIt(e) !== whereIt(then))) return true;
    // Not now on a later card about what goes out, or that card's own answer taken back.
    return log.read({ kinds: ["decision_resolved", "decision"], fromSeq: asked + 1, limit: ALL, text: taskId }).some((e) => e.kind === "decision" && (e.body as Bodies["decision"]).again === s.card) || holds(taskId, asked);
  };
  const holds = (taskId: string, since: number): boolean =>
    log.read({ kinds: ["decision_resolved"], fromSeq: since + 1, limit: ALL }).some((e) => {
      const r = e.body as Bodies["decision_resolved"];
      const d = r.by === "user" && r.option === "hold" ? decisions.get(r.decisionId) : undefined;
      return d?.taskId === taskId && !!d.untrusted;
    });

  const kept = () => standing.list().filter(forOneTask);
  const look = (taskId?: string) => {
    for (const s of kept()) if ((!taskId || s.taskId === taskId) && ended(s)) standing.revoke(s.id);
  };
  const unsub = log.subscribe((e) => {
    let taskId: string | undefined;
    if (e.kind === "task_event") taskId = broughtIn(e.body as Bodies["task_event"]) ? (e.body as Bodies["task_event"]).taskId : undefined;
    else if (e.kind === "task_open" || e.kind === "task_state") taskId = (e.body as { taskId: string }).taskId;
    else if (e.kind === "decision_resolved" && (e.body as Bodies["decision_resolved"]).option === "hold") taskId = decisions.get((e.body as Bodies["decision_resolved"]).decisionId)?.taskId;
    if (!taskId || !kept().some((s) => s.taskId === taskId)) return;
    const id = taskId;
    queueMicrotask(() => look(id)); // once everybody has read this line
  });
  queueMicrotask(() => look());

  return {
    offer(d) {
      const u = d.untrusted;
      if (!o.on() || !d.taskId || !u || (u.step !== "branch_push" && u.step !== "pr_open") || !u.to || u.first || d.stop || d.look?.left.length) return undefined;
      if (!(u.at?.branch ?? u.branch) || namesAnotherAct(d.question, d.goLabel)) return undefined;
      return { action: u.step, where: [u.to.toLowerCase()], task: true };
    },
    keep(d, at, label) {
      if (!this.offer(d) || from(d.taskId!).some((k) => !d.untrusted!.from.includes(k))) return undefined;
      return standing.keepTask({ card: d.decisionId, taskId: d.taskId!, taskTitle: tasks.get(d.taskId!)?.title ?? "", repo: d.untrusted!.to!, text: label, at });
    },
    of(taskId, q) {
      const acts = STEPS[q.step as StandingAction];
      const s = acts && o.on() && !standing.asksFirst(taskId) ? kept().find((x) => x.taskId === taskId) : undefined;
      if (!acts || !s || ended(s) || namesAnotherAct(q.text, q.default)) return undefined;
      const d = decisions.get(s.card!)!;
      const repo = s.orgs![0]!;
      if (githubNames(`${q.text}\n${q.default ?? ""}`).repos.some((r) => r !== repo)) return undefined;
      const go = { id: s.id, text: s.text, at: s.createdAt, repo, acts };
      if (q.step === "branch_push" || q.step === "pr_open") return !q.first && sameTarget(targetOf(q, tasks.get(taskId)?.place), onCard(d)) ? go : undefined;
      const only = o.owned(taskId).map((x) => x.toLowerCase()).filter((x) => x.startsWith(`${repo}#`));
      return only.length ? { ...go, only } : undefined;
    },
    stop: () => unsub(),
  };
}
