// D1302, at the door itself: what comes with a report (pictures, an Auto's stop, another AI's finding) and which pull
// request a comment is on. Each is one check; without it that line lets a step through, or asks the person again.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, StandingView } from "@ducter/protocol";
import { createAskDoor } from "../src/ask-door.ts";
import { createKeptGoes } from "../src/kept-goes.ts";
import { openLog } from "../src/log.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});

function boot(action: StandingView["action"] = "pr_open") {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix the export", project: "", place: { kind: "none" }, harness: "codex", brief: "Fix it" } });
  const standing: StandingView[] = [{ id: "st_1", action, text: "don't ask me about these", orgs: ["acme"], createdAt: "2026-12-01T00:00:00.000Z" }];
  const goals = { scopes: () => [], words: () => [], get: () => undefined } as never;
  const owned = () => ["acme/board#41"];
  const prompts: string[] = [];
  let acts: string[] = [];
  const wait = { for: undefined as Promise<void> | undefined };
  const door = createAskDoor({
    log, goals, owned,
    handoffs: () => [], repoOf: () => "acme/board", standing: () => standing, on: () => true, asksFirst: () => false,
    ask: () => async (p) => (await wait.for, undefined) ?? wordsAlone(p, false) ?? (prompts.push(p), { text: JSON.stringify({ acts, kind: "step", handed: null, settled: null, held: null, same: null, changed: null, can: "asker", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false }) }),
    kept: createKeptGoes({ standing: { covers: (a) => (a === action ? standing[0] : undefined) }, goals, from: () => [], whereOf: () => ({ owner: "acme", repo: "acme/board" }), owned }),
    marked: () => [], branchOf: () => "fix/a", canWrite: async () => true, step: async () => ({ ok: false, text: "" }), pr: async () => undefined, ready: async () => ({ ok: false, message: "" }), readyJudge: () => undefined, lang: () => "en", soonMs: 30,
  });
  const goes = async (reads: string[], text: string, step: string | undefined, body: object = {}) => {
    acts = reads;
    const r = await door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [{ id: "q", text, blocking: true, reversible: false, default: "Do it", ...(step ? { step } : {}) }], ...body } as Bodies["report"]);
    return r?.left.length === 0;
  };
  return { goes, prompts, log, wait };
}
const SHOTS = { media: [{ id: "a", kind: "image", name: "before.png" }, { id: "b", kind: "image", name: "after.png" }] };

test("pictures with it: the step is read and goes, and the reading is told it can't see them", async () => {
  const b = boot();
  expect(await b.goes(["open_pr"], "Open the PR with the before and after?", "pr_open", SHOTS)).toBe(true);
  expect(b.prompts[0]).toContain("2 pictures or files come with this report. You can't see them");
  // What they show is the person's to look at: nothing goes out, and nothing else settles it.
  expect(await b.goes(["own_work"], "Go on with this look?", undefined, SHOTS)).toBe(false);
});

test("an Auto's run: the stamp on every push and pull request is no reason to ask; a rule it met, a check or a waiting push is", async () => {
  const stop = (kind: string) => ({ stop: { kind, keepId: "k1", title: "Minder" } });
  const b = boot();
  expect(await b.goes(["open_pr"], "Open the PR?", "pr_open", stop("pr_gate"))).toBe(true);
  for (const kind of ["rule", "check", "widening"]) expect([kind, await b.goes(["open_pr"], `Open the PR (${kind})?`, "pr_open", stop(kind))]).toEqual([kind, false]);
  expect(await b.goes(["own_work"], "Go on?", undefined, stop("pr_gate"))).toBe(false); // none of theirs covers it
});

test("another AI's open finding asks, and nobody reads it away", async () => {
  const b = boot();
  expect(await b.goes(["open_pr"], "Open the PR?", "pr_open", { look: { by: "codex", left: ["the export still loses a row"] } })).toBe(false);
  expect(b.prompts).toEqual([]);
});

test("a comment: on the task's own pull request, never on somebody else's", async () => {
  const b = boot("pr_comment");
  expect(await b.goes(["progress_comment"], "Answer the reviewer on #41?", "pr_comment")).toBe(true);
  expect(await b.goes(["progress_comment"], "Answer on acme/board#99?", "pr_comment")).toBe(false);
  expect(await b.goes(["progress_comment", "push_own_branch"], "Answer on #41 and push?", "pr_comment")).toBe(false);
});

test("a reading that doesn't come holds a step that goes by its name alone for a moment only, and what it says later counts for nothing", async () => {
  const b = boot();
  let late!: () => void;
  b.wait.for = new Promise((r) => (late = r));
  // Left for its card, which goes by the step's name as it did before (github-go-d1302: "nobody could read").
  expect(await b.goes(["open_pr", "approve_or_merge_by_hand"], "Open the PR?", "pr_open")).toBe(false);
  const read = () => b.log.read({ stream: "asks", kinds: ["ask_read"], limit: 9 }).map((e) => (e.body as { why: string }).why);
  expect(read()).toEqual(["no_answer"]);
  late();
  await Bun.sleep(0);
  expect(read()).toEqual(["no_answer"]);
});
