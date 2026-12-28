// D1222 with D1214: a yes Ducter needs from nobody (it finishes the pull request itself), one another task
// already asks for, and a question that was kept from the person are no "ask them" for a resting task, and
// nothing the partner is woken for. A real core, fake readings; names and pull requests are made up.
import { afterEach, expect, test } from "bun:test";
import type { Bodies, TaskCard } from "@ducter/protocol";
import type { Exec } from "@ducter/protocol/src/checks-run.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { nextPrompt, parseNext, type NextFacts, type NextRead } from "../src/next-ask.ts";
import { AGAIN_MS, SETTLE_MS } from "../src/next-step.ts";
import { tempDir, tick } from "./helpers.ts";

const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});
const flush = async () => {
  for (let i = 0; i < 25; i++) await tick();
};
const PR = "acme/app#42";
const HEAD = "6e40aaca4c0000000000000000000000000000aa";
const gh = { draft: false };
const exec: Exec = async (argv) => {
  const path = argv[2] ?? "";
  const out = (v: unknown) => ({ exitCode: 0, stdout: JSON.stringify(v) });
  if (/pulls\/\d+$/.test(path)) return out({ head: HEAD, ref: "fix", base: "main", state: "open", merged: false, merge: "clean", draft: gh.draft });
  if (/check-runs/.test(path)) return out([{ name: "ci", status: "completed", conclusion: "success" }]);
  if (/\/status$/.test(path)) return out({ state: "success", n: 0, failed: [], pending: [] });
  return out([]);
};
const ASK: NextRead = { steps: [{ who: "person", what: "your yes to merge #42", pr: PR }] };

async function boot(answer: (f: NextFacts) => NextRead = () => ASK) {
  gh.draft = false;
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-12-28T08:00:00Z"));
  const facts: NextFacts[] = [];
  const core = startCore({
    dataDir: t.dir, port: 0, batchMs: 5, clock,
    work: { exec, ownedEveryMs: 24 * 3_600_000 },
    nextAsk: async (f) => (facts.push(f), answer(f)),
    // GitHub can't be read: Ducter can't finish it after all.
    prFinish: { gh: async () => ({ code: 1, out: "", err: "no" }), judge: async () => ({ passed: true, held: false, asks: false, named: false }) },
    askRead: async () => ({ text: JSON.stringify({ acts: ["approve_or_merge_by_hand"], person: null, handed: null, settled: null, held: null, same: null, changed: null, can: "ducter", kind: "theirs", way: null, undo: null, outside: false, finding: false, fact: false, limit: false }) }),
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "laptop" },
  } as never);
  core.setPartner({ onTrigger: () => {} });
  const sent: { taskId: string; text: string }[] = [];
  core.setRunner({ async send(taskId: string, text: string) { sent.push({ taskId, text }); return { delivered: "prompted" as const }; }, async openTask() { return {} as TaskCard; }, async interrupt() {}, async drop() {} } as never);
  stops.push(t.cleanup, () => core.stop());
  const say = (kind: string, taskId: string, body: object) => core.log.append({ stream: `task:${taskId}`, origin: kind === "task_open" ? "system" : "task", kind, body: { taskId, ...body } } as never);
  const h = {
    core, clock, facts, sent, say,
    open: async (id: string) => {
      say("task_open", id, { title: `task ${id}`, brief: "Fix the login page and get it merged", place: { kind: "none", device: "local" }, harness: "codex" });
      say("checkpoint", id, { text: "opened the PR", owns: [PR] });
      await core.work.owned.sweep();
      sent.length = 0;
    },
    turn: async (id: string, summary: string, wait = SETTLE_MS) => {
      core.tasks.setState(id, "working", "hot");
      say("report", id, { state: "done", summary, questions: [], evidence: [] });
      core.tasks.setState(id, "done", "warm");
      clock.advance(wait);
      await flush();
    },
    allow: () => core.standing.hear("k1", { kind: "grant", action: "pr_finish", orgs: ["acme"], quote: "acme 里我自己的 PR，复审通过就合并" }, clock.now() ? new Date(clock.now()).toISOString() : ""),
    asks: () => sent.filter((m) => m.text.includes("needs_input")).map((m) => m.taskId),
    stuck: () => core.log.read({ kinds: ["next_step"], limit: 100 }).filter((e) => (e.body as Bodies["next_step"]).stuck).length,
  };
  return h;
}

test("a reviewed pull request Ducter finishes on their permission: nobody is told to ask, the partner isn't woken; when it can't, they are asked", async () => {
  const h = await boot();
  h.allow();
  await h.open("t1");
  h.say("report", "rev", { state: "progress", summary: `Reviewed ${PR} at ${HEAD.slice(0, 10)}: passes.`, questions: [], evidence: [] });
  await h.turn("t1", "Green and reviewed. Not merged.");
  await h.turn("t1", "Still not merged.", AGAIN_MS);
  await h.turn("t1", "Nothing new.", AGAIN_MS);
  expect(h.facts.length).toBeGreaterThan(0);
  expect(h.facts[0]!.prs[0]!.stands).toContain("Ducter merges it by itself");
  expect(h.sent).toEqual([]);
  expect(h.stuck()).toBe(0);
  // Ducter looked and it is the person's after all: now the task is told to ask, once.
  await h.core.tasks; // (nothing else changed)
  h.core.standing.hear("k2", { kind: "revoke", action: "pr_finish", quote: "还是问我" }, new Date(h.clock.now()).toISOString());
  await h.turn("t1", "Waiting for the merge.", AGAIN_MS);
  expect(h.asks()).toEqual(["t1"]);
});

test("without a review of this commit, or as a draft, it stays the person's step", async () => {
  const h = await boot();
  h.allow();
  await h.open("t1");
  await h.turn("t1", "Green. Not merged.");
  expect(h.asks()).toEqual(["t1"]);
});

test("two tasks on one pull request: only the first is told to ask; its card open, still only it; dropped, the other one", async () => {
  const h = await boot();
  await h.open("t1");
  await h.open("t2");
  await h.turn("t1", "Green. Not merged.");
  await h.turn("t2", "Reviewed, nothing left.");
  expect(h.asks()).toEqual(["t1"]);
  h.say("decision", "t1", { decisionId: "d1", question: "Merge #42?", goLabel: "Merge it", defaultOption: "hold", reversible: false });
  await h.turn("t2", "Nothing new here.", AGAIN_MS);
  expect(h.asks()).toEqual(["t1"]);
  expect(h.stuck()).toBe(0);
  h.say("decision_resolved", "t1", { decisionId: "d1", option: "hold", by: "ended" });
  h.core.tasks.setState("t1", "dropped", "parked");
  h.clock.advance(AGAIN_MS);
  await flush();
  h.clock.advance(AGAIN_MS);
  await flush();
  expect(h.asks()).toEqual(["t1", "t2"]);
});

test("a question that was kept from the person isn't sent back to them by another way, until they say something", async () => {
  const h = await boot();
  await h.open("t1");
  h.core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a1", taskId: "t1", question: "Merge #42?", does: "Merge it", would: "asked", why: "again", ms: 1 } } as never);
  await h.turn("t1", "Green. Not merged.");
  await h.turn("t1", "Nothing new.", AGAIN_MS);
  expect(h.facts[0]!.notAsked).toMatchObject([{ asked: "Merge #42?" }]);
  expect(nextPrompt(h.facts[0]!)).toContain("<not_asked");
  expect(h.asks()).toEqual([]);
  expect(h.stuck()).toBe(0);
  h.core.log.append({ stream: "task:t1", origin: "user", kind: "task_event", body: { taskId: "t1", role: "user", from: "user", text: "how does it stand?" } } as never);
  await h.turn("t1", "It stands green.", AGAIN_MS);
  expect(h.asks()).toEqual(["t1"]);
});

test("the pull request a yes is about is read from its number when the reading leaves it out", () => {
  const w = { title: "t", asked: "a", said: [], reports: [], prs: [{ ref: PR, stands: "open" }, { ref: "acme/app#43", stands: "open" }], waits: [] } as unknown as NextFacts;
  expect(parseNext('{"steps":[{"who":"person","what":"your yes to merge #42"}]}', w).steps[0]).toMatchObject({ who: "person", pr: PR });
});
