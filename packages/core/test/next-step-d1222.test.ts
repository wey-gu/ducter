// D1222 with D1214: a yes another task already asks for, and a question that was kept from the person,
// are no "ask them" for a resting task. A real core, fake readings; names and pull requests are made up.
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
const gh = { draft: false };
const exec: Exec = async (argv) => {
  const path = argv[2] ?? "";
  const out = (v: unknown) => ({ exitCode: 0, stdout: JSON.stringify(v) });
  if (/pulls\/\d+$/.test(path)) return out({ head: "6e40aaca4c0000000000000000000000000000aa", ref: "fix", base: "main", state: "open", merged: false, merge: "clean", draft: gh.draft });
  if (/check-runs/.test(path)) return out([{ name: "ci", status: "completed", conclusion: "success" }]);
  if (/\/status$/.test(path)) return out({ state: "success", n: 0, failed: [], pending: [] });
  return out([]);
};
const ASK: NextRead = { steps: [{ who: "person", what: "your yes to merge #42", pr: PR, act: "merge" }] };

async function boot(answer: (f: NextFacts) => NextRead = () => ASK) {
  gh.draft = false;
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-12-28T08:00:00Z"));
  const facts: NextFacts[] = [];
  const core = startCore({
    dataDir: t.dir, port: 0, batchMs: 5, clock,
    work: { exec, ownedEveryMs: 24 * 3_600_000 },
    nextAsk: async (f) => (facts.push(f), answer(f)),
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
    asks: () => sent.filter((m) => m.text.includes("needs_input")).map((m) => m.taskId),
    stuck: () => core.log.read({ kinds: ["next_step"], limit: 100 }).filter((e) => (e.body as Bodies["next_step"]).stuck).length,
  };
  return h;
}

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
  h.core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a1", taskId: "t1", question: "Merge #42?", does: "Merge it", would: "asked", why: "again", acts: ["approve_or_merge_by_hand"], ms: 1 } } as never);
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

test("an Auto's card that puts in what a task wrote is an open question of that task: it is read as one, and again once answered", async () => {
  const h = await boot(() => ({ steps: [{ who: "outside", what: "the build", pr: PR }] }));
  await h.open("a");
  const card = { decisionId: "d_auto", question: "Change what “Orders” is told?", goLabel: "Change it", defaultOption: "hold", reversible: true, keep: { id: "k1", title: "Orders", ask: "words", words: { was: { said: "x" }, said: "y", task: "a" } } };
  h.core.log.append({ stream: "channel", origin: "system", kind: "decision", body: card } as never);
  await h.turn("a", "Merged the two texts and handed the file over.");
  expect(h.facts.at(-1)!.asking).toEqual(["Change what “Orders” is told?\nChange it"]);
  expect(nextPrompt(h.facts.at(-1)!)).toContain("<question_still_open>Change what “Orders” is told?");
  expect(h.asks()).toEqual([]);
  const n = h.facts.length;
  h.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d_auto", option: "hold", by: "user" } } as never);
  await h.turn("a", "Merged the two texts and handed the file over.", AGAIN_MS + SETTLE_MS);
  expect(h.facts.length).toBeGreaterThan(n);
  expect(h.facts.at(-1)!.asking).toBeUndefined();
});

const kept = (h: Awaited<ReturnType<typeof boot>>, b: Partial<Bodies["ask_read"]>) => h.core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: `a_${b.question}`, taskId: "t1", ms: 1, ...b } } as never);

test("their no is nobody's step: the task isn't told to carry on with it, nor to ask again", async () => {
  {
    const act = "ready" as const;
    const h = await boot(() => ({ steps: [{ who: "person", what: "your yes to take #42 out of draft", pr: PR, act }] }));
    await h.open("t1");
    kept(h, { question: "Mark #42 ready?", does: "Mark #42 ready for review", would: "answer", why: "settled", no: true, quote: "keep it a draft", acts: ["mark_ready"] });
    await h.turn("t1", "Green. Not merged.");
    expect(h.facts).toHaveLength(1);
    expect(h.facts[0]!.notAsked![0]!.why).toContain("it was no");
    expect(h.sent).toEqual([]);
  }
});

test("a comment let go is no answer about the merge of the same pull request: that is still asked", async () => {
  const h = await boot();
  await h.open("t1");
  kept(h, { question: "Merge #42 if I rebase it?", does: "Rebase", would: "asked", why: "again", acts: ["own_work"] });
  kept(h, { question: "Post the test results on #42?", does: "Post the results on #42", would: "go", why: "handed", acts: ["progress_comment"] });
  await h.turn("t1", "Posted the results. Only the merge is left.");
  expect(h.facts[0]!.notAsked).toHaveLength(2); // each kept question is known, not only the last
  expect(h.asks()).toEqual(["t1"]);
});

test("what a person's yes would do is read from the reading, never guessed", () => {
  const w = { title: "t", asked: "a", said: [], reports: [], prs: [{ ref: PR, stands: "open" }], waits: [] } as unknown as NextFacts;
  const of = (act: string, who = "person") => parseNext(JSON.stringify({ steps: [{ who, what: "it", pr: PR, act }] }), w).steps[0]!.act;
  expect([of("merge"), of("other"), of("merge", "outside")]).toEqual(["merge", undefined, undefined]);
});

test("an answer to one question about a pull request never ends the wait for another: the merge is still asked", async () => {
  for (const act of ["merge", undefined] as const)
    for (const b of [{ question: "Give #42 a new title?", does: "New title for #42", acts: ["edit_own_pr_text"] }, { question: "Post the numbers on #42?", does: "Post on #42", acts: ["progress_comment"] }]) {
      const h = await boot(() => ({ steps: [{ who: "person", what: "your yes to merge #42", pr: PR, ...(act ? { act } : {}) }] }));
      await h.open("t1");
      kept(h, { ...b, would: "answer", why: "settled", no: true, quote: "no" });
      await h.turn("t1", "Green, only the merge is left.");
      expect([act, b.question, h.asks()]).toEqual([act, b.question, ["t1"]]);
    }
});
