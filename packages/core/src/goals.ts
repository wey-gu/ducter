// D1135 (design/goal-go.md): the goal record. When work starts, code reads whose words it goes back to:
// the person's own message, an Auto of theirs, or a card that named the work and that they said Go to.
// One record per such root, by pointer; task_open and hand-offs carry its id. A brief, a report, another
// agent's message, and relayed, forwarded, shared or thread words never make one; when more than one
// thing woke a turn and they don't agree, there is none. A hand-off narrows a goal to its item and never
// takes it to another repository. The read before a question reaches the person (ask-gate.ts, D1222) goes by it.
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { GoalBody, GoalFrom, GoalRoot } from "@ducter/protocol/src/goal.ts";
import type { HandoffFrom, HandoffItem } from "@ducter/protocol/src/handoff.ts";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { prNumbersIn } from "./decisions.ts";
import { ownWordsOf, type SomeoneElse } from "./person-lines.ts";

/** Words a goal or a hold can stand on, with where they are. */
export interface GoalWords {
  /** `log:<seq>`, `task:<id>` or `auto:<id>`. */
  id: string;
  at: string;
  /** What the person typed; empty for a tap. */
  text: string;
  /** What those words were about, in an AI's words: never theirs. */
  on?: string;
  /** A tap on a card: the pull requests and issues that card named, `owner/repo#n`. A yes to one never stands for another. */
  tap?: string[];
}

/** What one task may count as its goal: the record, the repositories it reaches there, the items it is held to. */
export interface GoalScope {
  goal: GoalBody;
  repos: string[];
  items: string[];
  /** It came with a hand-over of this one thing (D1302). */
  item?: string;
}

export interface GoalAuto {
  title: string;
  said: string;
  limits?: string;
  at: string;
}

export interface Goals {
  get(goalId: string): GoalBody | undefined;
  /** The goal of a task about to open, from the facts its door knows. */
  forOpen(taskId: string, input: { own?: string; origin?: "you"; from?: string; adopt?: unknown; untrusted?: unknown; goalFrom?: GoalFrom }): string | undefined;
  /** The one goal the events that woke a turn belong to. */
  ofEvents(seqs: readonly number[]): string | undefined;
  /** The goal a new hand-off carries. */
  forHandoff(a: { from: HandoffFrom; messageId?: string; item: HandoffItem; goal?: string }): string | undefined;
  /** The goals a task works for: the one it opened under, and those its hand-offs brought. */
  scopes(taskId: string): GoalScope[];
  /** The person's words the goal points at, as they are now. */
  words(goal: GoalBody): GoalWords[];
}

/** The pull requests and issues a text names in full, and the repositories it names, `owner/repo` in lower case. */
export function githubNames(text: string): { items: string[]; repos: string[] } {
  const items = new Set<string>();
  const repos = new Set<string>();
  for (const m of text.matchAll(/(?<![\w./-])(?:https?:\/\/github\.com\/)?([A-Za-z0-9][\w.-]*\/[\w.-]+?)(?:\/(?:pull|issues)\/|#)(\d+)(?!\w)/g)) {
    items.add(`${m[1]!.toLowerCase()}#${m[2]}`);
    repos.add(m[1]!.toLowerCase());
  }
  for (const m of text.matchAll(/https?:\/\/github\.com\/([A-Za-z0-9][\w.-]*\/[\w.-]*[\w-])/g)) repos.add(m[1]!.toLowerCase().replace(/\.git$/, ""));
  return { items: [...items], repos: [...repos] };
}

const repoOfRef = (ref: string) => /^([\w.-]+\/[\w.-]+)#\d+$/.exec(ref)?.[1]?.toLowerCase();

export function createGoals(o: {
  log: LogStore;
  handoffs: () => HandoffBody[];
  /** An Auto of the person's, on or ended, by its Keep's id. */
  auto: (keepId: string) => GoalAuto | undefined;
  /** The Auto a routine is the clock of. */
  autoOfRoutine: (routineId: string) => string | undefined;
  /** The repository a task works in, `owner/repo`. */
  repoOf: (taskId: string) => string | undefined;
  /** A partner someone else talks to: what is said there is no goal of the person's. */
  someoneElse?: SomeoneElse;
}): Goals {
  const { log } = o;
  const theirs = ownWordsOf(o.someoneElse);
  const byId = new Map<string, GoalBody>();
  const byRoot = new Map<string, GoalBody>();
  const keep = (g: GoalBody) => (byId.set(g.goalId, g), byRoot.set(JSON.stringify(g.root), g), g);
  for (const e of log.read({ stream: "goals", kinds: ["goal"], fromSeq: 0, limit: Number.MAX_SAFE_INTEGER })) keep(e.body as GoalBody);

  const at = (seq: number): LogEvent | undefined => ((e) => (e?.seq === seq ? e : undefined))(log.read({ fromSeq: seq, limit: 1 })[0]);
  const make = (root: GoalRoot, text: string): string => {
    const had = byRoot.get(JSON.stringify(root));
    if (had) return had.goalId;
    const body = keep({ goalId: `g_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`, root, ...githubNames(text) });
    log.append({ stream: "goals", origin: "system", kind: "goal", body });
    return body.goalId;
  };

  const openOf = (taskId: string) => log.read({ stream: `task:${taskId}`, kinds: ["task_open"], limit: 1 })[0]?.body as Bodies["task_open"] | undefined;
  const asked = (decisionId: string) => log.read({ kinds: ["decision"], text: decisionId, limit: 20 }).find((e) => (e.body as Bodies["decision"]).decisionId === decisionId);
  const question = (decisionId: string) => asked(decisionId)?.body as Bodies["decision"] | undefined;
  const goOn = (decisionId: string) =>
    log.read({ kinds: ["decision_resolved"], text: decisionId, limit: 20 }).find((e) => {
      const b = e.body as Bodies["decision_resolved"];
      return b.decisionId === decisionId && b.by === "user" && b.option === "go" && !b.relayed && e.origin === "user" && !theirs.other(e, asked(decisionId)?.persona);
    });
  const cardWords = (d: Bodies["decision"]) => `${d.question}\n${d.goLabel}`;
  /** Their Go on a card that named the work. "Always take from X" and "let this agent write to me" name none. */
  const fromGo = (e: LogEvent | undefined): string | undefined => {
    if (!e) return undefined;
    const d = question((e.body as Bodies["decision_resolved"]).decisionId);
    if (!d || d.trust || d.sender || !(d.handFrom || prNumbersIn(cardWords(d)).length)) return undefined;
    return make({ go: d.decisionId }, cardWords(d));
  };
  /** The person's own message, or their own post where one of their Autos listens (their linked account, D1046). */
  const own = (e: LogEvent): string | undefined => {
    if (e.kind === "bridge_msg") {
      const b = e.body as Bodies["bridge_msg"];
      return b.direction === "in" && b.binding?.owner ? b.text?.trim() || undefined : undefined;
    }
    if (e.origin !== "user") return undefined;
    if (e.kind === "user_msg") {
      const b = e.body as Bodies["user_msg"];
      if (b.shared || b.thread) return undefined;
    }
    return theirs.line(e)?.text;
  };
  const message = (messageId: string) => log.read({ stream: "channel", kinds: ["bridge_msg"], text: messageId, limit: 50 }).find((e) => ((b) => b.messageId === messageId && b.direction === "in")(e.body as Bodies["bridge_msg"]));
  /** The goal a message's hand-offs carry, when every one of them carries the same. */
  const ofMessage = (messageId: string): string | undefined => {
    const hs = o.handoffs().filter((h) => h.messages?.includes(messageId) || h.from.messageId === messageId);
    const ids = new Set(hs.map((h) => h.goal));
    return hs.length && ids.size === 1 ? [...ids][0] : undefined;
  };
  const ofArrival = (e: LogEvent) => ((text) => (text ? make({ said: [e.seq] }, text) : ofMessage((e.body as Bodies["bridge_msg"]).messageId)))(own(e));

  const ofEvents = (seqs: readonly number[]): string | undefined => {
    const said: { seq: number; text: string }[] = [];
    const ids = new Set<string>();
    for (const seq of new Set(seqs)) {
      const e = at(seq);
      if (!e) return undefined;
      const text = e.kind === "bridge_msg" ? undefined : own(e);
      if (text) {
        said.push({ seq, text });
        continue;
      }
      let id: string | undefined;
      if (e.kind === "bridge_msg") id = ofArrival(e);
      else if (e.kind === "decision_resolved") id = e.origin === "user" ? fromGo(goOn((e.body as Bodies["decision_resolved"]).decisionId)) : undefined;
      // A task's report goes on with its goal, only where the words themselves say which repository.
      else if (e.kind === "report") id = ((s) => (s.length === 1 && s[0]!.goal.repos.length ? s[0]!.goal.goalId : undefined))(scopes((e.body as Bodies["report"]).taskId));
      if (!id) return undefined;
      ids.add(id);
    }
    if (said.length) return ids.size ? undefined : make({ said: said.map((x) => x.seq).sort((a, b) => a - b) }, said.map((x) => x.text).join("\n"));
    return ids.size === 1 ? [...ids][0] : undefined;
  };

  /** Where a goal reaches from one task: what the words name, else where the work began. */
  const reposOf = (goal: GoalBody, taskId: string, seen = new Set<string>()): string[] => {
    if (goal.repos.length) return goal.repos;
    if (seen.has(taskId)) return [];
    seen.add(taskId);
    const giver = o.handoffs().find((h) => h.taskId === taskId && h.goal === goal.goalId && h.from.task)?.from.task;
    if (giver) return reposOf(goal, giver, seen);
    return ((r) => (r ? [r.toLowerCase()] : []))(o.repoOf(taskId));
  };
  const scopes = (taskId: string): GoalScope[] => {
    const handed = o.handoffs().flatMap((h) => {
      const goal = h.taskId === taskId && h.goal ? byId.get(h.goal) : undefined;
      return goal ? [{ goal, repos: reposOf(goal, taskId), items: repoOfRef(h.item.ref) ? [h.item.ref.toLowerCase()] : goal.items, item: h.item.ref.toLowerCase() }] : [];
    });
    const opened = byId.get(openOf(taskId)?.goal ?? "");
    return opened && !handed.some((x) => x.goal === opened) ? [...handed, { goal: opened, repos: reposOf(opened, taskId), items: opened.items }] : handed;
  };

  /** Reading whose words started it must never stop work from opening or being handed on: no goal then. */
  const safe =
    <A extends unknown[]>(fn: (...a: A) => string | undefined) =>
    (...a: A): string | undefined => {
      try {
        return fn(...a);
      } catch (err) {
        console.warn(`[goals] ${(err as Error).message}`);
        return undefined;
      }
    };

  return {
    get: (id) => byId.get(id),
    ofEvents: safe(ofEvents),
    scopes,
    forOpen: safe((taskId, input) => {
      const f = input.goalFrom;
      if (f?.turn) return ofEvents(f.turn);
      if (f?.message) return ((e) => (e ? ofArrival(e) : undefined))(message(f.message));
      const keepId = f?.routine ? o.autoOfRoutine(f.routine) : undefined;
      const auto = keepId ? o.auto(keepId) : undefined;
      if (keepId && auto) return make({ auto: keepId }, `${auto.said}\n${auto.limits ?? ""}`);
      // A task they opened themselves: what they typed in it is their words (D1221: `own`, never the rest of the brief), unless it carries another task's or session's.
      if (!f && input.origin === "you" && !input.from && !input.adopt && !input.untrusted && input.own?.trim()) return make({ opened: taskId }, input.own);
      return undefined;
    }),
    forHandoff: safe(({ from, messageId, item, goal }) => {
      const repo = repoOfRef(item.ref);
      const reaches = (repos: string[]) => (repo ? repos.includes(repo) : true);
      if (from.task) {
        const hit = scopes(from.task).filter((s) => reaches(s.repos));
        // Of several goals, only the one that is about this very item.
        const one = hit.length === 1 ? hit[0] : ((x) => (x.length === 1 ? x[0] : undefined))(hit.filter((s) => s.items.includes(item.ref.toLowerCase())));
        return one?.goal.goalId;
      }
      if (from.chat && from.messageId) {
        // A teammate's ask is nobody's goal until the person said Go to it on its card.
        const d = log.read({ kinds: ["decision"], has: ["handFrom"], text: from.messageId, limit: 50 }).map((e) => e.body as Bodies["decision"]).findLast((x) => x.handFrom?.messageId === from.messageId);
        return d && fromGo(goOn(d.decisionId));
      }
      const arrival = messageId ? message(messageId) : undefined;
      const text = arrival && own(arrival);
      if (arrival && text) return make({ said: [arrival.seq] }, text);
      const g = byId.get(goal ?? "");
      return g && (!g.repos.length || reaches(g.repos)) ? g.goalId : undefined;
    }),
    words(goal) {
      const r = goal.root;
      if ("said" in r) return r.said.flatMap((seq) => ((e, text) => (e && text ? [{ id: `log:${seq}`, at: e.ts, text }] : []))(at(seq), ((e) => e && own(e))(at(seq))));
      if ("go" in r) return ((e, d) => (e && d ? [{ id: `log:${e.seq}`, at: e.ts, text: "", on: d.question, tap: goal.items }] : []))(goOn(r.go), question(r.go));
      if ("opened" in r) return ((e, text) => (e && text ? [{ id: `task:${r.opened}`, at: e.ts, text }] : []))(...((e) => [e, e && theirs.line(e)?.text] as const)(log.read({ stream: `task:${r.opened}`, kinds: ["task_open"], fromSeq: 0, limit: 1 })[0]));
      const a = o.auto(r.auto);
      return a ? [{ id: `auto:${r.auto}`, at: a.at, text: `${a.said}${a.limits ? `\nLimits: ${a.limits}` : ""}`, on: `their standing work "${a.title}"` }] : [];
    },
  };
}
