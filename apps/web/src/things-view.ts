// D1263 (design/tasks-page.md §4a): how the things the person asked for stand on the Tasks page, as data. What each
// one weighs, which heading of the person's own it stands under, and which waits fold. Pure, so a test reads it
// without a DOM; things.tsx draws it. Core says what a thing is and how it stands (D1259); nothing here works that out.
import { type Attention, ownGroup, type TaskGroupView, type ThingView } from "@ducter/protocol";

/** What a thing weighs, the heaviest first: a raised card, a row that stands still, a row that breathes, a line, a ticked line. */
export type Weight = "needs" | "stuck" | "moving" | "waiting" | "done";
export const WEIGHTS: Weight[] = ["needs", "stuck", "moving", "waiting", "done"];
const rank = (w: Weight) => WEIGHTS.indexOf(w);

/** Waits in sight under one heading, and what got done today; the rest are one line. */
export const WAITS_SHOWN = 6;

export interface Row {
  thing: ThingView;
  /** What it is now. */
  now: Weight;
  /** Where it stood when the page was opened: it keeps that place while the person looks. */
  at: Weight;
  pinned: boolean;
}

export interface Block {
  /** `group:<id>`, `needs`, `rest` or `done`. */
  key: string;
  /** The person's own heading. */
  group?: TaskGroupView;
  rows: Row[];
  /** Waits, or what got done, behind one line: never one that asks, moves, is stuck or is pinned. */
  folded: Row[];
}

/** Where each thing stood when the person opened the page. */
export type Placed = Map<string, { at: Weight; group: string; n: number }>;

export interface ThingsIn {
  things: readonly ThingView[];
  groups?: readonly TaskGroupView[];
  pinned: (x: ThingView) => boolean;
  /** Whether it asks something, or only stopped or didn't work out (and offers the tap that goes on). */
  weigh: (x: ThingView) => Weight;
  placed: Placed;
}

/** The heading of the person's own that a thing stands under: where its main task is, else any task of it. */
export function headingOf(x: ThingView, groups: readonly TaskGroupView[] = []): TaskGroupView | undefined {
  const own = groups.filter((g) => ownGroup(g) && !g.hand);
  const of = (id: string) => own.find((g) => g.members.some((m) => "taskId" in m && m.taskId === id));
  for (const id of [x.main, ...x.tasks]) {
    const g = id && of(id);
    if (g) return g;
  }
  return undefined;
}

/**
 * A doubtful task starts as a thing of its own and may join another moments later (D1259). While the person looks, both
 * stay where they are: the joined one keeps its row with what its own tasks say now, and the other isn't given that
 * task's question or state. `last` is what was drawn; it is emptied when they look away, and the join is drawn then.
 */
export function holdJoins(list: readonly ThingView[], last: Map<string, ThingView>, ended: (taskId: string) => boolean): ThingView[] {
  const there = new Set(list.map((x) => x.id));
  const out: ThingView[] = [];
  const held = new Map<string, string[]>(); // what it joined -> the tasks that still stand by themselves
  for (const was of last.values()) {
    if (there.has(was.id) || !was.tasks.length) continue;
    const into = list.find((x) => was.tasks.some((id) => x.tasks.includes(id)));
    if (!into) continue; // it is gone, not joined
    held.set(into.id, [...(held.get(into.id) ?? []), ...was.tasks]);
    out.push(share(into, was, was.tasks.filter((id) => into.tasks.includes(id)), ended));
  }
  const now = list.map((x) => ((off) => (off ? share(x, last.get(x.id) ?? x, x.tasks.filter((id) => !off.includes(id)), ended) : x))(held.get(x.id)));
  last.clear();
  for (const x of [...now, ...out]) last.set(x.id, x);
  return [...now, ...out];
}

/** The part of `x` that `tasks` are, as `was` is called and stood. */
function share(x: ThingView, was: ThingView, tasks: string[], ended: (taskId: string) => boolean): ThingView {
  const own = (id?: string) => !id || tasks.includes(id);
  // A question of no task (an Auto's) stays with the thing that has it.
  const asks = x.asks?.filter((a) => (a.taskId ? own(a.taskId) : x.id === was.id));
  const now = x.now?.filter(own);
  const { asks: _a, now: _n, doneToday, ...as } = was;
  const over = tasks.length > 0 && tasks.every(ended);
  const state = asks?.length ? "needs_you" : now?.length ? "working" : over ? (was.state === "failed" ? "failed" : "done") : ["needs_you", "working", "done"].includes(was.state) ? "waiting" : was.state;
  return { ...as, tasks, state, ...(asks?.length ? { asks } : {}), ...(now?.length ? { now } : {}), ...(state === "done" && (over || doneToday) ? { doneToday: true as const } : {}) };
}

/** Whether an ask of it still stands by how its task is now. What only they can do (a permission, a sign-in) has no
 *  question to answer, and its task still says it waits: core's word holds until the task goes on. */
export const asksStill = (a: { decisionId?: string }, now: Attention): boolean => now === "needs_you" || (!a.decisionId && now === "blocked");

/** The page from the top: what asks and is under no heading, the person's headings, the rest, what got done. */
export function thingBlocks(i: ThingsIn): Block[] {
  const rows = i.things.map((thing): Row & { g?: TaskGroupView; n: number } => {
    const now = i.weigh(thing);
    const g = headingOf(thing, i.groups);
    let p = i.placed.get(thing.id);
    // One that came while they look goes after what stands there: nothing above it moves.
    if (!p) i.placed.set(thing.id, (p = { at: now, group: g?.id ?? "", n: i.placed.size }));
    return { thing, now, at: p.at, pinned: i.pinned(thing), n: p.n, g: i.groups?.find((x) => x.id === p.group) };
  });
  rows.sort((a, b) => rank(a.at) - rank(b.at) || Number(b.pinned) - Number(a.pinned) || a.n - b.n);
  // Done before today and kept in sight by its pin: it isn't today's, and it is no wait. It leads its block.
  const kept = rows.filter((r) => r.pinned && r.now === "done" && r.at === "done" && !r.thing.doneToday);
  const block = (key: string, rs: typeof rows, group?: TaskGroupView): Block => ({ key, ...(group ? { group } : {}), rows: rs.map(({ thing, now, at, pinned }) => ({ thing, now, at, pinned })), folded: [] });
  const open = rows.filter((r) => r.at !== "done");
  const loose = open.filter((r) => !r.g);
  const lead = (b: Block, g?: string): Block => ({ ...b, rows: [...block("", kept.filter((r) => r.g?.id === g)).rows, ...b.rows] });
  const heads = new Map<string, typeof rows>();
  for (const r of open) if (r.g) heads.set(r.g.id, [...(heads.get(r.g.id) ?? []), r]);
  // Rows are by weight already, so a heading's first one says where it stands.
  const subjects = [...heads.values()].sort((a, b) => rank(a[0]!.at) - rank(b[0]!.at) || a[0]!.n - b[0]!.n).map((rs) => block(`group:${rs[0]!.g!.id}`, rs, rs[0]!.g));
  for (const r of kept) if (r.g && !heads.has(r.g.id)) heads.set(r.g.id, []), subjects.push(block(`group:${r.g.id}`, [], r.g));
  const asking = subjects.filter((b) => b.rows[0]?.at === "needs");
  const out = [block("needs", loose.filter((r) => r.at === "needs")), ...subjects, block("rest", loose.filter((r) => r.at !== "needs"))];
  // Two headings that both ask: the upper ones fold their waits, so the next question isn't pushed off the screen.
  for (const b of out) fold(b, asking.includes(b) && b !== asking.at(-1) ? 0 : WAITS_SHOWN);
  for (const b of out) if (b.key !== "needs") b.rows = lead(b, b.group?.id).rows;
  const done = block("done", rows.filter((r) => r.at === "done" && !kept.includes(r)));
  fold(done, WAITS_SHOWN, "done");
  out.push(done);
  return out.filter((b) => b.rows.length + b.folded.length);
}

function fold(b: Block, keep: number, w: Weight = "waiting"): void {
  const lines = b.rows.filter((r) => r.at === w);
  const may = (r: Row) => r.now === w && !r.pinned;
  const over = lines.filter(may).slice(Math.max(0, keep - lines.filter((r) => !may(r)).length));
  // One line in place of one line says less.
  if (over.length < 2) return;
  b.folded = over;
  b.rows = b.rows.filter((r) => !over.includes(r));
}
