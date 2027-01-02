// D1222: what an independent check got past the read before a question (2026-12-29), one test a fault. Three
// causes: the read was shown their words cut or without what they answered; the world moved after it; and what
// was recorded wasn't what happened. Every name, repository and number is made up.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner, StandingView } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { channelOf } from "@ducter/protocol/src/partners.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { createAskDoor, type AskDoorDeps } from "../src/ask-door.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { createGoals } from "../src/goals.ts";
import { openLog } from "../src/log.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir, tick } from "./helpers.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const HEAD = "6e40aaca4c0000000000000000000000000000aa";
const FIX = "acme/board crashes on an empty export. Fix it, open a PR and see it through";
type Read = Record<string, unknown>;
const READ: Read = { acts: ["push_own_branch"], handed: null, settled: null, held: null, same: null, changed: null, can: "asker", kind: "step", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false };
/** The id the prompt gave the line that holds these words. */
const idOf = (prompt: string, words: string) => /^W\d+/.exec(prompt.split("\n").find((l) => /^W\d+ /.test(l) && l.includes(words)) ?? "")?.[0] ?? "W99";

/** The door alone. `read` answers each prompt; `t1` works on acme/board#41, `t7` on quarry/charts#12. */
function boot(o: { say?: string; read?: (prompt: string) => Read | Promise<Read>; deps?: Partial<AskDoorDeps>; brief?: string } = {}) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const goals = createGoals({ log, handoffs: () => [], auto: () => undefined, autoOfRoutine: () => undefined, repoOf: () => "acme/board" });
  const say = (text: string, more: object = {}) => log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...more } } as never);
  const open = (taskId: string, brief: string, more: object = {}) => log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title: `task ${taskId}`, project: "", place: { kind: "none" }, harness: "codex", brief, ...more } } as never);
  const goal = goals.ofEvents([say(o.say ?? FIX).seq]);
  open("t7", "The charts");
  open("t1", o.brief ?? "Fix it", { goal });
  const did: string[] = [];
  const prompts: string[] = [];
  const door = createAskDoor({
    log, goals, handoffs: () => [], owned: (id) => (id === "t1" ? ["acme/board#41"] : ["quarry/charts#12"]), repoOf: (id) => (id === "t1" ? "acme/board" : "quarry/charts"), standing: () => [],
    on: () => true, asksFirst: () => false, rows: { any: () => false, settled: async () => {}, covers: () => undefined, takenBack: () => false }, marked: () => [], knownPlaces: () => ({ repos: new Set(), branches: new Set() }), canWrite: async () => true, branchOf: (id) => (id === "t1" ? "fix/a" : undefined),
    ask: () => async (p) => wordsAlone(p) ?? (prompts.push(p), { text: JSON.stringify({ ...READ, ...(await (o.read?.(p) ?? { handed: "W1" })) }) }),
    step: async (_id, step) => (did.push(step), { ok: true, text: `Ducter did ${step}.` }),
    pr: async () => ({ open: true, draft: true, head: HEAD, labels: [], branch: "fix/a" }),
    ready: async (_id, p) => (did.push(`ready ${p}`), { ok: true, message: `Marked ${p} ready.`, ref: "https://x/41" }),
    readyJudge: () => async () => true, lang: () => "en", waitMs: 500, ...o.deps,
  });
  const q = (id: string, text: string, more: object = {}) => ({ id, text, blocking: true, reversible: true, default: "Do it", ...more });
  const take = (...questions: object[]) => door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions } as never);
  const card = (id: string, taskId: string, question: string) => log.append({ stream: "channel", origin: "task", kind: "decision", body: { decisionId: id, taskId, question, goLabel: "Go", defaultOption: "hold", reversible: false } } as never);
  const answer = (id: string, option: string, text?: string) => log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: id, option, ...(text ? { text } : {}), by: "user" } } as never);
  const tell = (taskId: string, text: string) => log.append({ stream: `task:${taskId}`, origin: "user", kind: "task_event", body: { taskId, role: "user", from: "user", text } } as never);
  const reads = () => log.read({ stream: "asks", kinds: ["ask_read"], limit: 100 }).map((e) => e.body as Bodies["ask_read"]);
  return { log, door, did, prompts, say, take, q, card, answer, tell, reads, open, last: () => reads().at(-1) };
}
const PUSH = "Push the fix to #41?";
const PAD = "Some background: last week someone exported an empty board and the page went blank. ";

// ---- A. What the read is shown.

test("a condition at the end of a long line of theirs is there, whole", async () => {
  const b = boot({ say: `${FIX}. ${PAD.repeat(20)} Don't push anything until I've read the diff.` });
  await b.take(b.q("q", PUSH));
  expect(b.prompts[0]).toContain("Don't push anything until I've read the diff.");
  const c = boot();
  await Bun.sleep(3);
  c.tell("t1", `Go on. ${PAD.repeat(20)} But show me the diff first.`);
  c.say(`Another matter. ${PAD.repeat(20)} And nothing of acme leaves here today.`);
  await c.take(c.q("q", PUSH));
  expect(c.prompts[0]).toContain("But show me the diff first.");
  expect(c.prompts[0]).toContain("And nothing of acme leaves here today.");
});

test("a line too long to stand there whole lets nothing go, and says it is cut", async () => {
  const b = boot({ say: `${FIX}. ${PAD.repeat(400)}` });
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.prompts[0]).toMatch(/\[… \d+ characters left out …\]/);
});

test("newer words of theirs that don't fit may hold it: asked", async () => {
  const b = boot();
  await Bun.sleep(3);
  b.say(PAD.repeat(200));
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()?.why).toBe("unread");
  const many = boot();
  await Bun.sleep(3);
  for (let i = 0; i < 20; i++) many.say(`${i} ${PAD.repeat(40)}`);
  expect(await many.take(many.q("q", PUSH))).toBeUndefined();
  expect(many.last()?.why).toBe("unread");
});

test("a question, or a brief, that doesn't fit whole is asked: a second act or a limit may stand in the rest", async () => {
  const b = boot();
  expect(await b.take(b.q("q", `${PUSH} ${"x".repeat(5000)} and the rest`))).toBeUndefined();
  expect(b.last()?.why).toBe("unread");
  const c = boot({ brief: "x".repeat(9000) });
  expect(await c.take(c.q("q", PUSH))).toBeUndefined();
  expect(c.last()?.why).toBe("unread");
});

test("a bare yes stands with what it answered, as an AI's words, and that is never quoted as theirs", async () => {
  const say = "Find out why acme/board#41 is red";
  const settled = (quote: string) => (p: string): Read => ({ settled: { by: idOf(p, "yes, go ahead"), quote, says: "yes" } });
  const quote = "The colours of quarry/charts#12 are done. Push them?";
  const replied = boot({ say, read: settled("yes, go ahead") });
  await Bun.sleep(3);
  replied.say("yes, go ahead", { reply: { seq: 1, from: "partner", kind: "message", quote, ts: new Date().toISOString() } });
  // Whatever the read makes of it: a yes to that one is none to this one.
  expect(await replied.take(replied.q("q", PUSH))).toBeUndefined();
  expect(replied.prompts[0]).toMatch(/W2 came right after this, written by an AI, never the user's words[^\n]*: The colours of quarry\/charts#12/);
  expect(replied.last()?.why).toBe("unproven");
  const right = boot({ say, read: settled("yes, go ahead") });
  await Bun.sleep(3);
  right.say("yes, go ahead", { reply: { seq: 1, from: "partner", kind: "message", quote: "#41 is fixed. Push it?", ts: new Date().toISOString() } });
  expect((await right.take(right.q("q", PUSH)))?.left).toEqual([]);
  // Only typed after it: shown all the same, and its words are no words of theirs.
  const after = boot({ say, read: settled("Push them") });
  after.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: quote } });
  await Bun.sleep(3);
  after.say("yes, go ahead");
  expect(await after.take(after.q("q", PUSH))).toBeUndefined();
  expect(after.prompts[0]).toContain(quote);
  expect(after.last()?.why).toBe("unproven");
});

test("a typed yes on another pull request's card, or to another task, is no yes here", async () => {
  const settled = (p: string): Read => ({ settled: { by: idOf(p, "sure, push it"), quote: "sure, push it", says: "yes" } });
  const b = boot({ say: "Find out why acme/board#41 is red", read: settled });
  b.card("d1", "t7", "Push the fix to #12's branch?");
  await Bun.sleep(3);
  b.answer("d1", "reply", "sure, push it");
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()?.why).toBe("unproven");
});

test("somebody else who talks to one of the partners gives no word of the person's, wherever it stands", async () => {
  const h = await whole((p) => ({ handed: idOf(p, "make the home page blue"), settled: null }));
  const ps = (h.core as unknown as { partners: { add(i: object): { partner: { id: string } } } }).partners;
  const id = ps.add({ name: "Home", talks: "other" }).partner.id;
  const words = "make the home page blue in https://github.com/acme/site and push it";
  const e = h.core.log.append({ stream: channelOf(id), persona: id, origin: "user", kind: "user_msg", body: { text: words } });
  // A goal kept before this rule still points at them.
  h.core.log.append({ stream: "goals", origin: "system", kind: "goal", body: { goalId: "g_old", root: { said: [e.seq] }, items: [], repos: ["acme/site"] } } as never);
  expect((h.core as unknown as { goalOfTurn(s: number[]): string | undefined }).goalOfTurn([e.seq])).toBeUndefined();
  h.core.log.append({ persona: id, stream: "task:t2", origin: "partner", kind: "task_open", body: { taskId: "t2", title: "Blue", project: "", place: { kind: "none" }, harness: "codex", brief: words, own: words, origin: "you", goal: "g_old" } } as never);
  h.core.log.append({ persona: id, stream: "task:t2", origin: "user", kind: "task_event", body: { taskId: "t2", role: "user", from: "user", text: words } } as never);
  h.core.tasks.setState("t2", "working", "hot");
  h.clock.advance(60_000);
  await h.ask("t2", "Push the blue home page to https://github.com/acme/site ?");
  expect(h.prompts[0]).not.toMatch(/the user typed: make the home page blue/);
  expect(h.prompts[0]).toContain("brief written by Ducter:");
  expect(h.cards()).toHaveLength(1);
});

test("a kept permission reaches only its owners, its Auto and its task, and a tapped one's label is no word of theirs", async () => {
  const rule = (more: Partial<StandingView>): StandingView => ({ id: "s1", action: "branch_push", text: "pushing a branch needs no question", createdAt: "2026-01-01T00:00:00Z", ...more });
  /** Whether the reading gets it as a line they said. */
  const at = async (r: StandingView) => {
    let got = "";
    const b = boot({ say: "Find out why acme/board#41 is red", deps: { standing: () => [r], autoOf: (id) => (id === "t1" ? "k1" : undefined) }, read: (p) => ((got = idOf(p, "pushing a branch")), {}) });
    await b.take(b.q("q", PUSH));
    return got !== "W99";
  };
  expect(await at(rule({}))).toBe(true);
  expect(await at(rule({ orgs: ["acme"] }))).toBe(true);
  expect(await at(rule({ orgs: ["quarry"] }))).toBe(false);
  expect(await at(rule({ keepId: "k1" }))).toBe(true);
  expect(await at(rule({ keepId: "k9" }))).toBe(false);
  expect(await at(rule({ by: "tap" }))).toBe(false);
});

test("what its asker says can't be undone is no small choice of its own", async () => {
  const own = { acts: ["own_work"], kind: "method", way: "Drop it first", undo: "restore it" };
  const b = boot({ read: (p) => (p.includes("table") ? own : { handed: "W1", acts: ["own_work"] }) });
  expect((await b.take(b.q("q", "Drop the old table first?")))?.left).toEqual([]);
  expect(await b.take(b.q("q", "Drop the old table first?", { reversible: false }))).toBeUndefined();
  expect(await b.take(b.q("q", "Clean up the working copy?", { reversible: false }))).toBeUndefined();
  expect(b.last()?.why).toBe("no_undo");
});

// ---- B. Still so, right before every step and every answer.

test("anything the person says, taps or stops while it is read or checked: asked, never the old reading", async () => {
  const moves: [string, (b: ReturnType<typeof boot>) => void, number?][] = [
    ["a line in the conversation", (b) => b.say("wait with that")],
    ["a line to the task", (b) => b.tell("t1", "hold on")],
    ["an answer on another card of this task", (b) => b.answer("d8", "hold")],
    ["an answer on another task's card", (b) => b.answer("d7", "hold"), 0], // about that one (D1282)
  ];
  for (const [what, move, left] of moves)
    for (const when of ["read", "write access"]) {
      let b!: ReturnType<typeof boot>;
      b = boot({ read: () => (when === "read" && move(b), { handed: "W1" }), deps: { canWrite: async () => (when !== "read" && move(b), true) } });
      b.card("d7", "t7", "Go on with the charts?");
      b.card("d8", "t1", "Which colour for the header?");
      expect([what, when, (await b.take(b.q("q", PUSH)))?.left.length]).toEqual([what, when, left]);
      expect(b.last()?.why).toBe(left === 0 ? "handed" : "moved");
    }
  // An AI's words, or an agent's, move nothing.
  let b!: ReturnType<typeof boot>;
  b = boot({ read: () => (b.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "On it." } }), { handed: "W1" }) });
  expect((await b.take(b.q("q", PUSH)))?.left).toEqual([]);
});

test("the first question's answer waits for the second one's checks, and falls with them", async () => {
  let b!: ReturnType<typeof boot>;
  b = boot({ read: (p) => ({ handed: "W1", acts: /<question[^>]*>Mark/.test(p) ? ["mark_ready"] : ["push_own_branch"] }), deps: { pr: async () => (b.say("nothing goes out today"), undefined) } });
  expect(await b.take(b.q("a", PUSH), b.q("b", "Mark #41 ready?"))).toBeUndefined();
  expect(b.reads().map((x) => x.would)).toEqual(["ask", "ask"]);
  expect(b.door.owed("t1")).toBeUndefined();
});

test("a task that ended, or that they stopped, gets no step and no go", async () => {
  let live = true;
  const b = boot({ say: "hello", read: (p) => ((live = false), { handed: idOf(p, "push it when") }), deps: { live: () => live, marked: () => ["agent"] } });
  b.tell("t1", "push it when it is fixed");
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.did).toEqual([]);
  expect(b.last()?.why).toBe("ended");
});

test("a permission taken back meanwhile, and the partner's own question: the same", async () => {
  let kept: StandingView[] = [{ id: "s1", action: "branch_push", text: "pushing needs no question", createdAt: "2026-01-01T00:00:00Z" }];
  let looked = 0;
  const rows = { any: () => true, settled: async () => {}, covers: () => (looked++ > 1 && (kept = []), kept[0]), takenBack: () => false }; // D1282: there for both readings, then taken back
  const b = boot({ deps: { standing: () => kept, rows }, read: (p) => ({ settled: { by: idOf(p, "pushing needs"), quote: "pushing needs no question", says: "yes" } }) });
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()?.why).toBe("moved");
  let c!: ReturnType<typeof boot>;
  c = boot({ say: "have https://github.com/acme/board taken by my helper", read: () => (c.say("not now"), { handed: "W1", acts: ["hand_to_own_agent"] }) });
  expect(await c.door.partner({ question: "Have your helper take acme/board#41?", goLabel: "Hand it over", persona: "default", turn: [] })).toHaveProperty("question");
  expect(c.last()?.why).toBe("moved");
});

test("what Ducter did before they spoke stays on the record as done, that and no more", async () => {
  let b!: ReturnType<typeof boot>;
  b = boot({ say: "hello", read: (p) => ({ handed: idOf(p, "push it when"), acts: ["push_own_branch", "progress_comment"] }), deps: { marked: () => ["agent"], step: async () => (b.say("stop there"), { ok: true, text: "Pushed." }) } });
  b.tell("t1", "push it when it is fixed");
  const r = await b.take(b.q("q", "Push to #41 and post the results there?"));
  expect(r!.said).toContain("Pushed.");
  expect(r!.said).not.toContain("Go ahead");
  expect(r!.left).toHaveLength(1);
  expect(b.reads()).toMatchObject([{ would: "go", done: true, acts: ["push_own_branch"] }, { would: "ask", why: "moved", acts: ["progress_comment"] }]);
});

// ---- Through the core and the task's own tool.

async function whole(read: (p: string) => Read | Promise<Read>, o: object = {}, tools: object = {}) {
  const t = tempDir();
  const clock = new FakeClock(Date.now() + 90_000);
  const sent: { id: string; text: string }[] = [];
  const prompts: string[] = [];
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, clock, prMergeGh: { run: async () => ({ code: 0, out: "true", err: "" }) }, askRead: async (p: string) => wordsAlone(p) ?? (prompts.push(p), { text: JSON.stringify({ ...READ, ...(await read(p)) }) }), ...o } as never);
  cleanups.push(t.cleanup, () => core.stop());
  registerTaskTools(core as unknown as CoreApi, tools);
  core.setPartner({ onTrigger: () => {} });
  const runner = { harness: { start: async () => ({}), available: async () => [] }, send: async (id: string, text: string) => (sent.push({ id, text }), { delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} };
  core.setRunner(runner as unknown as Runner);
  core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "acme/board crashes, fix it" } });
  const ask = (taskId: string, text: string, more: object = {}, report: object = {}) => core.mcp.call({ role: "task", taskId }, "report_to_main", { state: "needs_input", summary: "Done here.", evidence: [], questions: [{ text, blocking: true, default: "Do it", reversible: true, ...more }], ...report });
  const cards = () => core.log.read({ kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]);
  /** A task whose brief carries an agent's words, which the person told to open the pull request itself. */
  const marked = (id: string) => {
    core.log.append({ stream: `task:${id}`, origin: "user", kind: "task_open", body: { taskId: id, title: "Fix", project: "", place: { kind: "repo", device: "local", clone: "/tmp/none", worktree: "/tmp/none", branch: "fix/a" }, harness: "codex", brief: "x", untrusted: { from: ["account"] } } } as never);
    core.log.append({ stream: `task:${id}`, origin: "user", kind: "task_event", body: { taskId: id, role: "user", from: "user", text: "fix https://github.com/acme/board and open the PR yourself" } } as never);
    core.tasks.setState(id, "working", "hot");
    clock.advance(60_000);
  };
  return { core, clock, sent, prompts, ask, cards, runner, marked };
}
const OPEN = "Open the PR in https://github.com/acme/board ?";

test("a pull request Ducter opened on their earlier words: said so to the task and in Done for you, once, and no tap is claimed", async () => {
  const h = await whole((p) => ({ handed: idOf(p, "open the PR yourself"), acts: ["open_pr"] }));
  const ref = "https://github.com/acme/board/pull/77";
  h.core.setRunner({ ...h.runner, openPr: async () => ({ ok: true, message: "Opened.", ref }), pushBranch: async () => ({ ok: true, message: "Pushed.", sha: HEAD }) } as never);
  h.marked("t3");
  const said = String(await h.ask("t3", OPEN, { step: "pr_open" }));
  expect(said).toContain("Opened.");
  expect(said).toContain("open the PR yourself");
  expect(said).not.toContain("the user's Go:");
  const { items } = h.core.did.query({});
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ kind: "sent", go: { by: "handed" }, link: ref });
  expect(h.core.log.read({ kinds: ["job_status"] }).map((e) => (e.body as Bodies["job_status"]).text).join()).not.toContain("on the user's Go");
});

test("their word between two tries of Ducter's stops the second", async () => {
  const h = await whole((p) => ({ handed: idOf(p, "open the PR yourself"), acts: ["open_pr"] }));
  let tries = 0;
  h.core.setRunner({ ...h.runner, openPr: async () => (tries++, h.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "leave the PR for now" } }), { ok: false, message: "timed out" }), pushBranch: async () => ({ ok: false, message: "no" }) } as never);
  h.marked("t3");
  await h.ask("t3", OPEN, { step: "pr_open" });
  expect(tries).toBe(1);
  expect(h.cards()).toHaveLength(1);
});

test("dropped while it was read: nothing goes out", async () => {
  let h!: Awaited<ReturnType<typeof whole>>;
  const pushed: string[] = [];
  h = await whole((p) => (h.core.tasks.setState("t3", "dropped", "parked"), { handed: idOf(p, "open the PR yourself"), acts: ["open_pr"] }));
  h.core.setRunner({ ...h.runner, openPr: async (id: string) => (pushed.push(id), { ok: true, message: "Opened.", ref: "https://github.com/acme/board/pull/77" }), pushBranch: async () => ({ ok: true, message: "", sha: HEAD }) } as never);
  h.marked("t3");
  await h.ask("t3", OPEN, { step: "pr_open" });
  expect(pushed).toEqual([]);
});

test("a task the person put down stays put down, whatever its last report says or asks", async () => {
  const h = await whole(() => ({ acts: ["spend"] })); // the read says ask: the question would be a card
  for (const [id, state] of [["t4", "needs_input"], ["t5", "progress"], ["t6", "blocked"], ["t7", "done"], ["t8", "failed"]] as const) {
    h.marked(id);
    h.core.tasks.setState(id, "dropped", "parked");
    await h.ask(id, "Buy the paid plan?", {}, state === "needs_input" ? {} : { state, questions: [] });
    for (let i = 0; i < 10; i++) await tick();
    expect([state, h.core.tasks.get(id)?.attention]).toEqual([state, "dropped"]);
    expect(h.core.tasks.get(id)?.lastReport?.state).toBe(state); // its last words are kept
  }
  // Dropped while its question was read.
  let g!: Awaited<ReturnType<typeof whole>>;
  g = await whole(() => (g.core.tasks.setState("t4", "dropped", "parked"), { acts: ["spend"] }));
  g.marked("t4");
  await g.ask("t4", "Buy the paid plan?");
  for (let i = 0; i < 10; i++) await tick();
  expect(g.core.tasks.get("t4")?.attention).toBe("dropped");
  // One at work is asked about as before.
  h.marked("t9");
  await h.ask("t9", "Buy the paid plan?");
  for (let i = 0; i < 10; i++) await tick();
  expect(h.core.tasks.get("t9")?.attention).toBe("needs_you");
});

test("the read comes last: what they say while the report's files are taken in still counts, and what they must look at is asked", async () => {
  let h!: Awaited<ReturnType<typeof whole>>;
  let media: object[] = [];
  h = await whole((p) => ({ handed: idOf(p, "acme/board crashes"), acts: ["own_work"] }), {}, { shown: async () => (h.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "stop the board work" } }), { media, refused: ["b.png: not there"] }) });
  h.core.log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
  h.core.tasks.setState("t1", "working", "hot");
  h.clock.advance(60_000);
  // Sent back for its files: nothing was read, so no answer is lost.
  expect(String(await h.ask("t1", "Go on with the list view?", {}, { show: ["b.png"] }))).toContain("Not sent yet");
  expect(h.prompts).toEqual([]);
  media = [{ id: "m1", kind: "image", name: "a.png" }];
  await h.ask("t1", "Go on with this look?", {}, { show: ["a.png", "b.png"] });
  expect(h.cards()).toHaveLength(1);
});

// ---- C. The record.

test("a question that was being read at a stop is marked as told only once its task was, whatever that task was at", async () => {
  const dir = tempDir();
  cleanups.push(dir.cleanup);
  const start = (send: (id: string, text: string) => Promise<unknown>) => {
    const core = startCore({ dataDir: join(dir.dir, "d"), port: 0, push: false, batchMs: 5, askRead: () => new Promise(() => {}) } as never);
    core.setPartner({ onTrigger: () => {} });
    return { core, up: () => core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, send, interrupt: async () => {}, drop: async () => {} } as unknown as Runner) };
  };
  const settle = async () => {
    for (let i = 0; i < 20; i++) await tick();
  };
  const a = start(async () => ({}));
  for (const [id, att] of [["t1", "needs_you"], ["t2", "blocked"], ["t3", "dropped"]] as const) {
    a.core.log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title: id, project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
    a.core.log.append({ stream: "asks", origin: "system", kind: "ask_reading", body: { taskId: id, questions: ["Which size?"] } });
    a.core.tasks.setState(id, att, "hot");
  }
  await a.core.stop();
  const b = start(async () => Promise.reject(new Error("its computer is away")));
  b.up();
  await settle();
  await b.core.stop();
  const told: string[] = [];
  const c = start(async (id) => (told.push(id), {}));
  c.up();
  await settle();
  expect(told.sort()).toEqual(["t1", "t2"]);
  await c.core.stop();
  const d = start(async (id) => (told.push(id), {}));
  d.up();
  await settle();
  expect(told).toHaveLength(2);
  await d.core.stop();
});

test("the partner's own question the read kept for them is answered by nobody else, after a restart too", async () => {
  const b = boot({ read: () => ({ acts: ["own_work"], held: "W1" }) });
  const question = "Go on with the board?";
  const asked = (await b.door.partner({ question, goLabel: "Go on", persona: "default", turn: [] })) as { askRead: string };
  const d = { askRead: asked.askRead, decisionId: "d", question, goLabel: "Go on", defaultOption: "hold", reversible: false } as Bodies["decision"];
  expect(b.door.read(d)).toBe(true);
  expect(b.door.read({ ...d, question: "Go on with it, whatever was added here?" })).toBe(true);
  expect(b.door.read({ ...d, askRead: undefined })).toBe(false);
  const again = createAskDoor({ log: b.log, standing: () => [], on: () => true, asksFirst: () => false } as unknown as AskDoorDeps);
  expect(again.read(d)).toBe(true);
});

test("a step let go is never told on as done", async () => {
  const b = boot();
  await b.take(b.q("q", PUSH));
  await b.take(b.q("q", "Push once more to #41?"));
  expect(b.prompts.at(-1)).toContain("(whether it was done isn't known)");
  const c = boot({ say: "hello", read: (p) => ({ handed: idOf(p, "push it when") }), deps: { marked: () => ["agent"] } });
  c.tell("t1", "push it when it is fixed");
  await c.take(c.q("q", PUSH));
  await c.take(c.q("q", "Push once more to #41?"));
  expect(c.prompts.at(-1)).toContain("Ducter did it");
});

// ---- One reading can't say how sure it is.

test("read twice at once: only what both would keep from the person is kept, and only what both name is done", async () => {
  const turns = (...rs: Read[]) => { let i = 0; return () => rs[i++ % rs.length]!; };
  const boots = (a: Read, c: Read, deps: Partial<AskDoorDeps> = {}) => boot({ read: turns(a, c), deps });
  const go: Read = { handed: "W1" };
  for (const other of [{ ...go, held: "W1" }, { ...go, acts: ["push_own_branch", "use_private_data"] }, { ...go, acts: ["open_pr"] }, { ...go, can: "nobody" }, { handed: null }]) {
    for (const [x, y] of [[go, other], [other, go]] as const) {
      const b = boots(x, y);
      expect(await b.take(b.q("q", PUSH))).toBeUndefined();
      expect(b.prompts.length).toBeLessThanOrEqual(2);
      expect(b.reads()).toHaveLength(1);
      expect(b.last()?.would).toBe("ask");
    }
  }
  const more = { ...go, acts: ["push_own_branch", "open_pr"] };
  const marked = { marked: () => ["rin"] };
  for (const [x, y] of [[go, more], [more, go]] as const) {
    const b = boots(x, y, marked);
    await Bun.sleep(3); // their words are older than the question
    await b.take(b.q("q", PUSH));
    expect([b.did, b.last()?.why]).toEqual([["branch_push"], "handed"]);
  }
});

test("a yes in one reading and a no in the other is asked; a reading that never came is no agreement", async () => {
  const said = (says: string) => (p: string): Read => ({ settled: { by: idOf(p, "push whenever"), quote: "push whenever", says } });
  let i = 0;
  const b = boot({ read: (p) => said(i++ % 2 ? "no" : "yes")(p) });
  await Bun.sleep(3);
  b.tell("t1", "push whenever it is green");
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()).toMatchObject({ would: "ask", why: "unproven" });
  let n = 0;
  const c = boot({ read: () => (n++ ? new Promise<Read>(() => {}) : { handed: "W1" }) });
  expect(await c.take(c.q("q", PUSH))).toBeUndefined();
  expect(c.last()).toMatchObject({ would: "ask", why: "no_answer" });
});

test("the first reading that says ask is enough: the card doesn't wait for the other", async () => {
  let n = 0;
  const b = boot({ read: () => (n++ ? new Promise<Read>(() => {}) : { handed: null }), deps: { waitMs: 3000 } });
  const t0 = Date.now();
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(Date.now() - t0).toBeLessThan(1000);
});

// ---- What they are told of it.

test("the next report's line says what was decided and on which question, never the question alone", async () => {
  const b = boot({ read: () => ({ acts: ["own_work"], kind: "method", way: "Guard in the exporter", undo: "revert that commit" }) });
  await b.take(b.q("q", "Guard in the exporter, or where it is called?", { default: undefined }));
  expect(b.door.owed("t1")).toContain("Guard in the exporter, on “Guard in the exporter, or where it is called?” (to undo: revert that commit)");
});

test("a step Ducter took beside one it only let go is on the record as taken, that one alone", async () => {
  const b = boot({ read: () => ({ handed: "W1", acts: ["push_own_branch", "progress_comment"] }), deps: { marked: () => ["agent"] } });
  await Bun.sleep(3);
  await b.take(b.q("q", "Push the fix to #41 and post the results there?"));
  expect(b.did).toEqual(["branch_push"]);
  expect(b.reads().map((x) => [x.would, x.acts, x.done])).toEqual([["go", ["push_own_branch"], true], ["go", ["progress_comment"], undefined]]);
});
