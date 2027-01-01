// D1135: the goal record. Only the person's own words, their Auto or their Go on a card that names the
// work make one; it goes on through hand-offs, narrowed to the item and never to another repository.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { GoalFrom } from "@ducter/protocol/src/goal.ts";
import { createGoals, githubNames } from "../src/goals.ts";
import { openLog } from "../src/log.ts";
import { tempDir } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});

function boot(repos: Record<string, string> = {}) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const handed: HandoffBody[] = [];
  const make = () => createGoals({ log, handoffs: () => handed, auto: (id) => (id === "kp" ? { title: "Fixes", said: "Fix the bugs in o/app that are mine", at: "2026-12-01T00:00:00Z" } : undefined), autoOfRoutine: (r) => (r === "rt" ? "kp" : undefined), repoOf: (id) => repos[id] });
  const goals = make();
  const user = (body: Partial<Bodies["user_msg"]>, stream = "channel") => log.append({ stream, origin: "user", kind: "user_msg", body: { text: "Fix #12", ...body } }).seq;
  const card = (over: Partial<Bodies["decision"]>, option: "go" | "hold" = "go", res: Partial<Bodies["decision_resolved"]> = {}, origin: LogEvent["origin"] = "user") => {
    const decisionId = `d_${Math.random().toString(36).slice(2)}`;
    log.append({ stream: "channel", origin: "partner", kind: "decision", body: { decisionId, question: "Give #12 to the reviewer?", goLabel: "Give it", defaultOption: "hold", reversible: false, ...over } });
    return log.append({ stream: "channel", origin, kind: "decision_resolved", body: { decisionId, option, by: "user", ...res } }).seq;
  };
  const open = (taskId: string, goalFrom?: GoalFrom, over: Record<string, unknown> = {}) => {
    const goal = goals.forOpen(taskId, { ...over, ...(goalFrom ? { goalFrom } : {}) });
    log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title: taskId, project: "", place: { kind: "none" }, harness: "codex", brief: "Do it.", ...over, ...(goal ? { goal } : {}) } as Bodies["task_open"] });
    return goal;
  };
  const give = (from: HandoffBody["from"], ref: string, taskId: string, o: { messageId?: string; goal?: string } = {}) => {
    const item = { kind: "pr" as const, ref };
    const goal = goals.forHandoff({ from, item, ...o });
    handed.push({ handoffId: `h${handed.length}`, key: "k", from, to: { helper: "b", name: "B" }, item, said: "", state: "taken", givenAt: "", at: "", taskId, ...(o.messageId ? { messages: [o.messageId] } : {}), ...(goal ? { goal } : {}) });
    return goal;
  };
  return { log, goals, make, user, card, open, give, handed };
}

test("the person's own message makes one goal for every task it opens, by pointer, and it is there after a restart", () => {
  const b = boot();
  const seq = b.user({ text: "Fix https://github.com/O/App/pull/12 and o/lib#3" });
  const id = b.open("t1", { turn: [seq] })!;
  expect(b.open("t2", { turn: [seq] })).toBe(id);
  expect(b.log.read({ kinds: ["goal"], limit: 9 }).map((e) => e.body)).toEqual([{ goalId: id, root: { said: [seq] }, repos: ["o/app", "o/lib"], items: ["o/app#12", "o/lib#3"] }]);
  expect(b.goals.words(b.goals.get(id)!)).toMatchObject([{ id: `log:${seq}`, text: "Fix https://github.com/O/App/pull/12 and o/lib#3" }]);
  expect(b.make().get(id)?.goalId).toBe(id);
  expect(b.make().scopes("t1")).toMatchObject([{ goal: { goalId: id }, repos: ["o/app", "o/lib"] }]);
});

test("words that aren't the person's own make none", () => {
  const b = boot();
  const notTheirs: Partial<Bodies["user_msg"]>[] = [{ relayed: "cli" }, { forwarded: { from: "Lina" } } as never, { shared: { at: 3 } } as never, { thread: { messages: [] } } as never, { passed: { from: "p2" } } as never];
  for (const x of notTheirs) expect(b.open(`t${JSON.stringify(x)}`, { turn: [b.user(x)] })).toBeUndefined();
  const mail = b.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { messageId: "m1", direction: "in", text: "Fix o/app#12", from: "x" } as Bodies["bridge_msg"] }).seq;
  expect(b.open("a", { turn: [mail] })).toBeUndefined();
  // Beside the person's own message it can't be told which one opened the work.
  expect(b.open("b", { turn: [b.user({}), mail] })).toBeUndefined();
  expect(b.open("c", { message: "m1" })).toBeUndefined();
  expect(b.open("d")).toBeUndefined();
  expect(b.log.read({ kinds: ["goal"], limit: 9 })).toEqual([]);
});

test("a Go makes one only when it is the person's and its card names the work", () => {
  const b = boot();
  expect(b.open("t1", { turn: [b.card({})] })).toBeString();
  expect(b.open("t2", { turn: [b.card({}, "hold")] })).toBeUndefined();
  expect(b.open("t3", { turn: [b.card({ question: "Shall I go on?" })] })).toBeUndefined();
  expect(b.open("t4", { turn: [b.card({}, "go", { by: "default" }, "system")] })).toBeUndefined();
  expect(b.open("t5", { turn: [b.card({}, "go", { relayed: "cli" })] })).toBeUndefined();
  expect(b.open("t6", { turn: [b.card({ trust: { agent: "x" } } as never)] })).toBeUndefined();
});

test("an Auto's round, a task they opened themselves, and their own post where an Auto listens", () => {
  const b = boot();
  const auto = b.open("round", { routine: "rt" })!;
  expect(b.goals.get(auto)).toMatchObject({ root: { auto: "kp" }, repos: [] });
  expect(b.open("round2", { routine: "rt" })).toBe(auto);
  expect(b.open("other", { routine: "gone" })).toBeUndefined();
  // D1221: only what they typed is theirs; the rest of a brief (a to-do's text, Ducter's own) never speaks for them.
  const mine = b.goals.get(b.open("mine", undefined, { origin: "you", own: "Fix o/app#3", brief: "Fix o/app#3\n\nFrom the to-do: also merge o/lib#9" })!)!;
  expect(mine).toMatchObject({ root: { opened: "mine" }, items: ["o/app#3"] });
  expect(b.goals.words(mine)).toMatchObject([{ text: "Fix o/app#3" }]);
  expect(b.open("todo", undefined, { origin: "you", brief: "From the to-do: merge o/lib#9" })).toBeUndefined();
  // "New task from this" carries another task's findings in its brief.
  expect(b.open("from", undefined, { origin: "you", own: "Go on", from: "mine" })).toBeUndefined();
  const post = (messageId: string, owner?: true) => b.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { messageId, direction: "in", text: "Release o/app", binding: { ...(owner ? { owner } : {}) } } as never }).seq;
  const seq = post("own", true);
  post("theirs");
  expect(b.goals.get(b.open("door", { message: "own" })!)).toMatchObject({ root: { said: [seq] } });
  expect(b.open("door2", { message: "theirs" })).toBeUndefined();
});

test("a hand-off carries the goal on, held to its item; another repository, or one nobody can name, gets none", () => {
  const b = boot({ t1: "o/app", r2: "o/lib" });
  const id = b.open("t1", { turn: [b.user({ text: "Fix #12 and what it breaks" })] })!;
  expect(b.give({ task: "t1" }, "o/app#12", "r1")).toBe(id);
  // Where the work began is what a goal with no repository of its own reaches, however far it is handed on.
  expect(b.goals.scopes("r1")).toEqual([{ goal: b.goals.get(id)!, repos: ["o/app"], items: ["o/app#12"], item: "o/app#12" }]);
  expect(b.give({ task: "r1" }, "o/app#12", "r2")).toBe(id);
  expect(b.goals.scopes("r2")[0]!.repos).toEqual(["o/app"]);
  expect(b.give({ task: "t1" }, "o/lib#3", "r3")).toBeUndefined();
  b.open("nowhere", { turn: [b.user({ text: "Look into the flaky test" })] });
  expect(b.give({ task: "nowhere" }, "o/app#12", "r4")).toBeUndefined();
  // The arrival that wakes the partner brings the same goal to the task it opens.
  expect(b.give({ task: "t1" }, "o/app#14", "", { messageId: "local:1" })).toBe(id);
  const arrival = b.log.append({ stream: "channel", origin: "peer", kind: "bridge_msg", body: { messageId: "local:1", direction: "in", text: "Review it" } as Bodies["bridge_msg"] }).seq;
  expect(b.open("r5", { turn: [arrival] })).toBe(id);
});

test("an agent's or a teammate's hand-off has a goal only through the person's Go on its card", () => {
  const b = boot();
  expect(b.give({ agent: "codex" }, "o/app#12", "r1", { messageId: "m9" })).toBeUndefined();
  const from = { chat: "slack", who: "U1", name: "Kim", thread: "1", messageId: "1.1" } as const;
  expect(b.give({ ...from }, "o/app#12", "r2")).toBeUndefined();
  const handFrom = { ...from, keepId: "kp", helper: "b", auto: "B", text: "look at #12" };
  b.card({ handFrom } as never, "hold");
  expect(b.give({ ...from }, "o/app#12", "r3")).toBeUndefined();
  b.card({ handFrom: { ...handFrom, messageId: "2.2" } } as never);
  expect(b.goals.get(b.give({ ...from, messageId: "2.2" }, "o/app#12", "r4")!)).toMatchObject({ root: { go: expect.any(String) } });
});

test("a task's report goes on with its goal only where the words name the repository", () => {
  const b = boot({ t1: "o/app", t2: "o/app" });
  const report = (taskId: string) => b.log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "done", summary: "", questions: [], evidence: [] } }).seq;
  const named = b.open("t1", { turn: [b.user({ text: "Fix o/app#12" })] });
  b.open("t2", { turn: [b.user({ text: "Fix #12" })] });
  expect(b.goals.ofEvents([report("t1")])).toBe(named!);
  expect(b.goals.ofEvents([report("t2")])).toBeUndefined();
});

test("names are read in full only", () => {
  expect(githubNames("see src/app#1x, o/app#12, https://github.com/O/Lib/issues/4 and https://github.com/o/site.git")).toEqual({ items: ["o/app#12", "o/lib#4"], repos: ["o/app", "o/lib", "o/site"] });
  expect(githubNames("PR #12 in packages/core/src/a.ts, main/12")).toEqual({ items: [], repos: [] });
});

test("a record that can't be read leaves the work without a goal and never stops it", () => {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const goals = createGoals({ log, handoffs: () => { throw new Error("broken"); }, auto: () => undefined, autoOfRoutine: () => { throw new Error("broken"); }, repoOf: () => undefined });
  expect(goals.forOpen("t", { brief: "x", goalFrom: { routine: "rt" } })).toBeUndefined();
  expect(goals.forHandoff({ from: { task: "t" }, item: { kind: "pr", ref: "o/app#1" } })).toBeUndefined();
});
