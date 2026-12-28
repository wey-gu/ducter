// D1214: work that isn't finished never rests without a next step and someone who takes it. A real core,
// a fake reading, a fake clock, a fake runner; every name and pull request is made up.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, OwnedSeen, Runner, TaskCard } from "@ducter/protocol";
import { FakeClock } from "../src/clock.ts";
import { startCore, triggersPartner } from "../src/core.ts";
import { nextAsk, nextPrompt, parseNext, prStands, type NextFacts, type NextRead } from "../src/next-ask.ts";
import { AGAIN_MS, SETTLE_MS } from "../src/next-step.ts";
import type { Exec } from "@ducter/protocol/src/checks-run.ts";
import { tempDir, tick } from "./helpers.ts";

const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});
const flush = async () => {
  for (let i = 0; i < 25; i++) await tick();
};
const PR = "acme/app#42";
/** GitHub's side of it: what the pull request is now. */
const gh = { merge: "clean", draft: false, changes: false };
const exec: Exec = async (argv) => {
  const path = argv[2] ?? "";
  const out = (v: unknown) => ({ exitCode: 0, stdout: JSON.stringify(v) });
  if (/pulls\/\d+$/.test(path)) return out({ head: "aaa", ref: "fix", base: "main", state: "open", merged: false, merge: gh.merge, draft: gh.draft });
  if (/reviews/.test(path)) return out(gh.changes ? [{ id: 1, by: "reviewer", at: "2026-12-27T00:00:00Z", state: "CHANGES_REQUESTED", text: "fix it" }] : []);
  if (/check-runs/.test(path)) return out([{ name: "ci", status: "completed", conclusion: "success" }]);
  if (/\/status$/.test(path)) return out({ state: "success", n: 0, failed: [], pending: [] });
  return out([]);
};
const seen = (over: Partial<NonNullable<OwnedSeen["standing"]>> = {}): OwnedSeen => ({ since: "2026-12-28T00:00:00Z", state: "open", head: "aaa", standing: { at: "2026-12-28T00:00:00Z", head: "aaa", merge: "clean", checks: { total: 2, passed: 2, failed: [], pending: [] }, ...over } });

function boot(answer: (f: NextFacts) => NextRead | Promise<NextRead>, o: { dir?: string; clock?: FakeClock; here?: { unpushed: number; dirty: number; commits?: string[] } } = {}) {
  const t = o.dir ? { dir: o.dir, cleanup: () => {} } : tempDir();
  const clock = o.clock ?? new FakeClock(Date.parse("2026-12-28T08:00:00Z"));
  const facts: NextFacts[] = [];
  const core = startCore({
    dataDir: t.dir,
    port: 0,
    batchMs: 5,
    clock,
    work: { exec, ownedEveryMs: 24 * 3_600_000 },
    nextAsk: async (f) => (facts.push(f), answer(f)),
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  const sent: { taskId: string; text: string; from?: string; mode?: string }[] = [];
  core.setRunner({ async send(taskId: string, text: string, mode?: string, from?: string) { sent.push({ taskId, text, mode, from }); return { delivered: "prompted" as const }; }, async openTask() { return {} as TaskCard; }, async interrupt() {}, async onlyHere() { return o.here; } } as unknown as Runner);
  let stopped = false;
  const stop = async () => void (!stopped && ((stopped = true), await core.stop()));
  stops.push(t.cleanup, stop);
  const say = (kind: string, taskId: string, body: object) => core.log.append({ stream: `task:${taskId}`, origin: kind === "task_open" || kind === "owned_news" ? "system" : "task", kind, body: { taskId, ...body } } as never);
  return {
    core, clock, facts, sent, dir: t.dir, stop,
    steps: () => core.log.read({ kinds: ["next_step"], limit: 100 }).map((e) => e.body as Bodies["next_step"]),
    open: (id: string, brief = "Fix the login page and get it merged", more: object = {}) => {
      say("task_open", id, { title: `task ${id}`, brief, place: { kind: "none", device: "local" }, harness: "codex", ...more });
      say("checkpoint", id, { text: "opened the PR", owns: [PR] });
    },
    /** The first look at its pull request; what it hears of that is not what is tested here. */
    stands: async (now: Partial<typeof gh> = {}) => {
      Object.assign(gh, { merge: "clean", draft: false, changes: false }, now);
      await core.work.owned.sweep();
      sent.length = 0;
    },
    /** One turn that ends with a report. */
    turn: async (id: string, state: Bodies["report"]["state"], summary: string, wait = SETTLE_MS) => {
      core.tasks.setState(id, "working", "hot");
      say("report", id, { state, summary, questions: [], evidence: [] });
      core.tasks.setState(id, state === "done" ? "done" : "blocked", "warm");
      clock.advance(wait);
      await flush();
    },
  };
}
const own = (what: string, ready?: true): NextRead => ({ steps: [{ who: "own", what, ...(ready ? { ready } : {}) }] });
const person = (what: string): NextRead => ({ steps: [{ who: "person", what }] });
const agent: NextRead = { steps: [{ who: "agent", what: "the author reworks it", pr: PR }] };

test("said done with a pull request that only waits for the person: the task is told to ask them, once", async () => {
  const h = boot(() => person("your yes to merge #42"));
  h.open("t1");
  await h.stands();
  await h.turn("t1", "done", "Reviewed and green. Not merged.");
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]).toMatchObject({ taskId: "t1", from: "ducter", mode: "queue" });
  expect(h.sent[0]!.text).toContain("your yes to merge #42");
  expect(h.sent[0]!.text).toContain("needs_input");
  // What it read: the ask, the pull request as GitHub has it, the report.
  expect(h.facts[0]).toMatchObject({ asked: "Fix the login page and get it merged", prs: [{ ref: PR }], reports: [{ state: "done", text: "Reviewed and green. Not merged." }] });
  expect(h.facts[0]!.prs[0]!.stands).toContain("no conflict");
  // It stops again without asking: not told a second time, the partner looks, once.
  await h.turn("t1", "done", "Still not merged.", AGAIN_MS);
  await h.turn("t1", "done", "Nothing new.", AGAIN_MS);
  expect(h.sent).toHaveLength(1);
  expect(h.steps().map((s) => [s.said, !!s.stuck])).toEqual([["person", false], [undefined, true], [undefined, false]]);
  const e = h.core.log.read({ kinds: ["next_step"], limit: 10 });
  expect(e.map((x) => triggersPartner(x))).toEqual([false, true, false]);
});

test("a finished piece that isn't out goes first, also while something else is waited for", async () => {
  const h = boot(() => own("push the solved conflict of #42", true), { here: { unpushed: 1, dirty: 4, commits: ["08:50 merge main"] } });
  h.open("t1");
  await h.stands({ merge: "dirty" });
  h.core.work.waiters.arm({ taskId: "t1", wakes: "task", reason: "the browser tests end", at: new Date(h.clock.now() + 3_600_000).toISOString() } as never);
  await h.turn("t1", "progress", "Solved the conflict; tests are running.");
  expect(h.facts[0]!.local).toEqual({ unpushed: 1, dirty: 4, commits: ["08:50 merge main"] });
  expect(h.facts[0]!.prs[0]!.stands).toContain("in conflict");
  // (The conflict itself is news of its pull request, a message of its own.)
  const told = h.sent.filter((m) => m.text.startsWith("Ducter read the record"));
  expect(told).toHaveLength(1);
  expect(told[0]!.text).toContain("on its own first");
  expect(told[0]!.text).toContain("ask the user where you may not"); // no permission comes with it
});

test("its own next step is said when nothing wakes it soon, twice at most; then the partner looks", async () => {
  const h = boot(() => own("cover the empty list"));
  h.open("t1");
  await h.stands();
  // Its own four-minute timer comes too; only what Ducter read is counted.
  const told = () => h.sent.filter((m) => m.text.includes("cover the empty list")).length;
  const every = (min: number) => h.core.work.waiters.arm({ taskId: "t1", wakes: "task", reason: "look again", at: new Date(h.clock.now() + min * 60_000).toISOString() } as never);
  every(4);
  await h.turn("t1", "progress", "Half of it is done.");
  expect(told()).toBe(0);
  for (const s of ["a", "b", "c", "d"]) every(600), await h.turn("t1", "progress", s, AGAIN_MS);
  expect(told()).toBe(2);
  expect(h.steps().filter((s) => s.stuck)).toHaveLength(1);
  // The person's words are something new: it counts from there.
  h.core.log.append({ stream: "task:t1", origin: "user", kind: "task_event", body: { taskId: "t1", role: "user", from: "user", text: "go on" } });
  await h.turn("t1", "progress", "e", AGAIN_MS);
  expect(told()).toBe(3);
});

test("read only when work is open and nothing else holds it, and once for the same facts", async () => {
  const h = boot(() => ({ steps: [] }));
  // Finished, nothing open: never read.
  h.core.log.append({ stream: "task:t0", origin: "system", kind: "task_open", body: { taskId: "t0", title: "a question", brief: "What is 2+2?", place: { kind: "none", device: "local" }, harness: "codex" } } as never);
  await h.turn("t0", "done", "4");
  expect(h.facts).toHaveLength(0);
  h.open("t1");
  await h.stands();
  // A question of its own is open: the person has it already.
  h.core.tasks.setState("t1", "working", "hot");
  h.core.log.append({ stream: "task:t1", origin: "task", kind: "report", body: { taskId: "t1", state: "needs_input", summary: "Merge?", questions: [{ id: "q", text: "Merge #42?", blocking: true }], evidence: [] } } as never);
  h.clock.advance(SETTLE_MS);
  await flush();
  expect(h.facts).toHaveLength(0);
  h.open("t2");
  await h.stands();
  await h.turn("t2", "done", "Handed on.");
  expect(h.facts).toHaveLength(1);
  // A turn with no report and nothing moved is the same stop.
  h.core.tasks.setState("t2", "working", "hot");
  h.core.tasks.setState("t2", "done", "warm");
  h.clock.advance(AGAIN_MS);
  await flush();
  expect(h.facts).toHaveLength(1);
  // New reports within ten minutes are read together, when the ten are over.
  await h.turn("t2", "done", "one");
  expect(h.facts).toHaveLength(2);
  await h.turn("t2", "done", "two");
  await h.turn("t2", "done", "three");
  expect(h.facts).toHaveLength(2);
  h.clock.advance(AGAIN_MS);
  await flush();
  expect(h.facts).toHaveLength(3);
  expect(h.facts[2]!.reports.at(-1)!.text).toBe("three");
  expect(h.sent).toHaveLength(0);
});

test("what changed while it was read wins", async () => {
  let answer: (r: NextRead) => void = () => {};
  const h = boot(() => new Promise((r) => (answer = r)));
  h.open("t1");
  await h.stands();
  await h.turn("t1", "done", "Done.");
  h.core.tasks.setState("t1", "working", "hot"); // the person wrote to it
  answer(own("carry on"));
  await flush();
  expect(h.sent).toHaveLength(0);
  expect(h.steps()).toHaveLength(0);
});

test("all that is left is another's on a watched pull request: its own timer is held; news of it lets go", async () => {
  const h = boot(() => agent);
  h.open("t1", "Review #42 until it merges");
  await h.stands({ changes: true });
  const at = new Date(h.clock.now() + 15 * 60_000).toISOString();
  h.core.work.waiters.arm({ taskId: "t1", wakes: "task", reason: "look at #42 again", at: at } as never);
  await h.turn("t1", "progress", "Sent back. Waiting for the author.");
  expect(h.sent).toHaveLength(0);
  h.clock.advance(16 * 60_000);
  await flush();
  expect(h.sent).toHaveLength(0); // it would only have looked again
  h.clock.advance(31 * 60_000); // the safety wake stays
  await flush();
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]!.text).toContain("look at #42 again");
});

test("a restart says nothing twice", async () => {
  const a = boot(() => person("your yes to merge #42"));
  a.open("t1");
  await a.stands();
  await a.turn("t1", "done", "Ready.");
  expect(a.sent).toHaveLength(1);
  await a.stop();
  const b = boot(() => person("your yes to merge #42"), { dir: a.dir, clock: new FakeClock(a.clock.now()) });
  b.core.tasks.setState("t1", "working", "hot");
  b.core.tasks.setState("t1", "done", "warm");
  b.clock.advance(AGAIN_MS);
  await flush();
  expect(b.facts).toHaveLength(0);
  expect(b.sent).toHaveLength(0);
});

test("the question holds for work in the middle of a turn too, and the answer keeps to the facts", async () => {
  const f: NextFacts = { title: "t", asked: "fix it", said: [{ at: "08:00", text: "all of it" }], reports: [{ at: "08:10", state: "progress", text: "on it" }], prs: [{ ref: PR, stands: prStands(seen({ draft: true, checks: { total: 3, passed: 2, failed: [], pending: ["queue"] } }).standing) }], local: { unpushed: 1, dirty: 0, commits: ["08:50 merge main"] }, others: [{ id: "t9", title: "review", state: "done", pr: PR }], waits: [], doing: ["Running the browser tests"] };
  const p = nextPrompt(f);
  for (const x of ["<doing_now>Running the browser tests</doing_now>", "08:50 merge main", "a draft", "every check passed but queue", '<other_task id="t9"']) expect(p).toContain(x);
  expect(p).not.toContain("has stopped");
  const r = await nextAsk(async () => ({ text: 'Here: {"steps":[{"who":"own","what":"push it.","ready":true},{"who":"agent","what":"look again","on":"t8","pr":"ACME/app#42"},{"who":"person","what":"say yes","ready":true},],"standing":false}' }))(f);
  expect(r).toEqual({ steps: [{ who: "own", what: "push it", ready: true }, { who: "agent", what: "look again", pr: PR }, { who: "person", what: "say yes" }] });
  expect(() => parseNext('{"steps":[{"who":"boss","what":"x"}]}', f)).toThrow("no answer");
  expect(() => parseNext("{}", f)).toThrow("no answer");
});
