// D1263: how the things the person asked for stand on the Tasks page: by what they ask, whole under the person's own
// headings, waits past six behind one line that never hides what asks, moves, is stuck or is pinned; and nothing
// changes place while the page is open.
import { expect, test } from "bun:test";
import type { TaskGroupView, ThingView } from "@ducter/protocol";
import { storyFold, storyItems } from "../src/story.ts";
import { thingsWords } from "../src/i18n-things.ts";
import { asksStill, holdJoins, thingBlocks, headingOf, type Placed, type Weight } from "../src/things-view.ts";

const thing = (id: string, w: Weight = "waiting", more: Partial<ThingView> = {}): ThingView & { w: Weight } => ({ id, main: id, persona: "default", name: id, tasks: [id], state: "waiting", askedAt: "2026-12-31T00:00:00Z", w, ...more });
const group = (id: string, members: string[], more: object = {}) => ({ id, name: id, by: "you", members: members.map((taskId) => ({ taskId })), ...more }) as unknown as TaskGroupView;
const page = (things: ThingView[], o: { groups?: TaskGroupView[]; pins?: string[]; placed?: Placed } = {}) =>
  thingBlocks({ things, groups: o.groups, pinned: (x) => !!o.pins?.includes(x.id), weigh: (x) => (x as ThingView & { w: Weight }).w, placed: o.placed ?? new Map() });
const said = (bs: ReturnType<typeof page>) => bs.map((b) => `${b.key}: ${b.rows.map((r) => r.thing.id).join(" ")}${b.folded.length ? ` +${b.folded.length}` : ""}`);

test("what asks is first, a heading stands whole, the rest by weight, then what got done", () => {
  const things = [thing("d", "done"), thing("w"), thing("m", "moving"), thing("a", "needs"), thing("s", "stuck"), thing("g1"), thing("g2", "needs"), thing("h1", "moving")];
  expect(said(page(things, { groups: [group("H", ["h1"]), group("G", ["g1", "g2"])] }))).toEqual(["needs: a", "group:G: g2 g1", "group:H: h1", "rest: s m w", "done: d"]);
});

test("a heading is the person's own: a group Ducter made is none", () => {
  const x = thing("a", "waiting", { tasks: ["a", "check"] });
  expect(headingOf(x, [group("P", ["a"], { by: "partner" })])).toBeUndefined();
  expect(headingOf(x, [group("P", ["a"], { by: "partner", named: true })])?.id).toBe("P");
  expect(headingOf(x, [group("G", ["check"])])?.id).toBe("G"); // the review alone was put there
});

test("waits past six fold, and never one that is pinned or began to move", () => {
  const ten = Array.from({ length: 10 }, (_, i) => thing(`w${i}`));
  expect(said(page(ten))).toEqual(["rest: w0 w1 w2 w3 w4 w5 +4"]);
  expect(said(page(ten, { pins: ["w9"] }))).toEqual(["rest: w9 w0 w1 w2 w3 w4 +4"]);
  const placed: Placed = new Map();
  page(ten, { placed });
  const moved = ten.map((x) => (x.id === "w8" ? { ...x, w: "moving" as const } : x));
  expect(page(moved, { placed })[0]!.rows.map((r) => r.thing.id)).toContain("w8");
  expect(said(page(ten.slice(0, 7)))).toEqual(["rest: w0 w1 w2 w3 w4 w5 w6"]); // a line for one says less than the one
});

test("a day with much done shows six of it", () => {
  expect(said(page([thing("m", "moving"), ...Array.from({ length: 9 }, (_, i) => thing(`d${i}`, "done"))]))).toEqual(["rest: m", "done: d0 d1 d2 d3 d4 d5 +3"]);
});

test("nothing that asks, moves or is stuck folds, however many", () => {
  for (const w of ["needs", "moving", "stuck"] as const) expect(page(Array.from({ length: 30 }, (_, i) => thing(`x${i}`, w)))[0]!.folded).toEqual([]);
});

test("two headings that ask: the upper one folds its waits", () => {
  const things = [thing("a", "needs"), thing("a1"), thing("a2"), thing("a3"), thing("b", "needs"), thing("b1"), thing("b2")];
  expect(said(page(things, { groups: [group("A", ["a", "a1", "a2", "a3"]), group("B", ["b", "b1", "b2"])] }))).toEqual(["group:A: a +3", "group:B: b b1 b2"]);
});

test("while the page is open a thing keeps its place, whatever it becomes, and a new one stands after its kind", () => {
  const placed: Placed = new Map();
  const at = (things: ThingView[]) => said(page(things, { placed }));
  expect(at([thing("a", "needs"), thing("m", "moving"), thing("n", "moving"), thing("w")])).toEqual(["needs: a", "rest: m n w"]);
  expect(at([thing("z", "moving"), thing("a", "moving"), thing("m", "done"), thing("n", "needs"), thing("w")])).toEqual(["needs: a", "rest: m n z w"]);
  expect(said(page([thing("z", "moving"), thing("a", "moving"), thing("m", "done"), thing("n", "needs"), thing("w")]))).toEqual(["needs: n", "rest: z a w", "done: m"]); // opened again
});

test("one that joins another while they look keeps its row, and its question stays its own", () => {
  const v = (id: string, more: Partial<ThingView> = {}): ThingView => ({ id, main: id, persona: "default", name: id, tasks: [id], state: "working", now: [id], askedAt: "2026-12-31T00:00:00Z", ...more });
  const drawn = new Map<string, ThingView>();
  const none = () => false;
  expect(holdJoins([v("a"), v("b")], drawn, none).map((x) => x.id)).toEqual(["a", "b"]);
  // b is a part of a now, and asks something.
  const joined = [v("a", { tasks: ["a", "b"], now: ["a"], state: "needs_you", asks: [{ taskId: "b", decisionId: "d" }] })];
  const [a, b] = holdJoins(joined, drawn, none);
  expect([a!.tasks, a!.state, a!.asks]).toEqual([["a"], "working", undefined]);
  expect([b!.id, b!.name, b!.tasks, b!.state, b!.asks?.[0]?.decisionId]).toEqual(["b", "b", ["b"], "needs_you", "d"]);
  // Still so at the next snapshot, and done when its task is.
  const later = holdJoins([v("a", { tasks: ["a", "b"], now: ["a"] })], drawn, (id) => id === "b");
  expect(later.map((x) => [x.id, x.state, x.doneToday])).toEqual([["a", "working", undefined], ["b", "done", true]]);
  // They looked away: the join is drawn. One that is gone is never held.
  drawn.clear();
  expect(holdJoins(joined, drawn, none).map((x) => x.id)).toEqual(["a"]);
  expect(holdJoins([v("c")], drawn, none).map((x) => x.id)).toEqual(["c"]);
});

test("a finished pinned one is never among the waits: today's first under Done today, an older one at the head of its block", () => {
  const today = thing("t", "done", { doneToday: true }), old = thing("o", "done", { doneToday: undefined });
  expect(said(page([thing("m", "moving"), thing("w"), thing("d", "done"), today], { pins: ["t"] }))).toEqual(["rest: m w", "done: t d"]);
  expect(said(page([thing("m", "moving"), thing("w"), old], { pins: ["o"] }))).toEqual(["rest: o m w"]);
  expect(said(page([thing("m", "moving"), old], { pins: ["o"], groups: [group("G", ["o"])] }))).toEqual(["group:G: o", "rest: m"]);
});

test("the story: what they typed, and the last thing it came to before they spoke again", () => {
  const it = (seq: number, p?: object, marks?: object[]) => ({ seq, end: seq + 9, n: 9, at: "2026-12-31T00:00:00Z", endAt: "2026-12-31T00:00:00Z", h: 2, ...(p ? { p } : {}), ...(marks ? { marks } : {}) }) as never;
  const slot = (seq: number, prompt: object, body: object[]) => ({ it: it(seq, prompt), turn: { seq, prompt, body } as never });
  const say = (items: ReturnType<typeof storyItems>) => items.map((x) => `${x.k}: ${x.text}`);
  const slots = [
    { it: it(1, { k: "brief", seq: 1, text: "New home page", by: "partner" }) },
    { it: it(10, { k: "partner", seq: 10, text: "redo it", yours: true }, [{ seq: 12, k: "report", w: "first" }, { seq: 14, k: "report", w: "second" }]) },
    { it: it(20, { k: "partner", seq: 20, text: "CI passed" }) },
    slot(30, { k: "you", seq: 30, text: "too tight" }, [{ k: "voice", seq: 31, text: "looking" }, { k: "steps", seq: 32, lines: [] }, { k: "voice", seq: 33, text: "wider now" }]),
    slot(40, { k: "go", seq: 40, label: "Publish", text: "" }, [{ k: "report", seq: 45, text: "published", state: "done" }]),
  ];
  expect(say(storyItems(slots))).toEqual(["said: redo it", "came: second", "said: too tight", "came: wider now", "go: Publish", "came: published"]);
  // The head says the latest report: the story ends before it.
  expect(say(storyItems(slots, { seq: 45, says: "published" })).at(-1)).toBe("go: Publish");
  const long = Array.from({ length: 30 }, (_, i) => ({ seq: i, k: "said" as const, text: String(i) }));
  const f = storyFold(long, false);
  expect([f.first[0]!.seq, f.hidden, f.rest[0]!.seq, f.rest.length]).toEqual([0, 21, 22, 8]);
  expect(storyFold(long, true).rest).toHaveLength(30);
});

test("what only they can do still asks while its task says it waits, and no longer once it goes on", () => {
  expect([asksStill({}, "blocked"), asksStill({}, "needs_you"), asksStill({}, "working"), asksStill({}, "done")]).toEqual([true, true, false, false]);
  // A question they answered is gone at once, though the snapshot still has it.
  expect(asksStill({ decisionId: "d" }, "blocked")).toBe(false);
});

test("both languages have the same words", () => {
  expect(Object.keys(thingsWords.zh)).toEqual(Object.keys(thingsWords.en));
});
