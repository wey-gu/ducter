// D1222: what the second independent check got past the read before a question (2026-12-29). Three causes: a
// line whose meaning stood in an AI's words was taken for a yes; something of theirs was missing and nobody
// said so; and the record came after the step. Every name, repository and number is made up.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { channelOf } from "@ducter/protocol/src/partners.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { SINCE_START, WORDS_START } from "../src/ask-gate.ts";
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
function boot(o: { say?: string; read?: (prompt: string) => Read | Promise<Read>; deps?: Partial<AskDoorDeps>; brief?: string; alone?: boolean; hold?: string; go?: string } = {}) {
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
  const alone: string[] = [];
  const since: string[] = [];
  const deps: AskDoorDeps = {
    log, goals, handoffs: () => [], owned: (id) => (id === "t1" ? ["acme/board#41"] : ["quarry/charts#12"]), repoOf: (id) => (id === "t1" ? "acme/board" : "quarry/charts"), standing: () => [],
    on: () => true, asksFirst: () => false, rows: { any: () => false, settled: async () => {}, covers: () => undefined, takenBack: () => false }, marked: () => [], knownPlaces: () => ({ repos: new Set(), branches: new Set() }), canWrite: async () => true, branchOf: (id) => (id === "t1" ? "fix/a" : undefined),
    ask: () => async (p) => (alone.push(...(p.startsWith(WORDS_START) ? [p] : [])), since.push(...(p.startsWith(SINCE_START) ? [p] : [])), wordsAlone(p, o.alone ?? true, o.hold, o.go)) ?? (prompts.push(p), { text: JSON.stringify({ ...READ, ...(await (o.read?.(p) ?? { handed: "W1" })) }) }),
    step: async (_id, step) => (did.push(step), { ok: true, text: `Ducter did ${step}.` }),
    pr: async () => ({ open: true, draft: true, head: HEAD, labels: [], branch: "fix/a" }),
    ready: async (_id, p) => (did.push(`ready ${p}`), { ok: true, message: `Marked ${p} ready.`, ref: "https://x/41" }),
    readyJudge: () => async () => true, lang: () => "en", waitMs: 500, ...o.deps,
  };
  const make = () => createAskDoor(deps);
  const door = make();
  const q = (id: string, text: string, more: object = {}) => ({ id, text, blocking: true, reversible: true, default: "Do it", ...more });
  const take = (...questions: object[]) => door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions } as never);
  const card = (id: string, taskId: string, question: string, askRead?: string) => log.append({ stream: "channel", origin: "task", kind: "decision", body: { decisionId: id, taskId, question, goLabel: "Go", defaultOption: "hold", reversible: false, ...(askRead ? { askRead } : {}) } } as never);
  const answer = (id: string, option: string, text?: string) => log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: id, option, ...(text ? { text } : {}), by: "user" } } as never);
  const tell = (taskId: string, text: string) => log.append({ stream: `task:${taskId}`, origin: "user", kind: "task_event", body: { taskId, role: "user", from: "user", text } } as never);
  const reads = () => log.read({ stream: "asks", kinds: ["ask_read"], limit: 100 }).map((e) => e.body as Bodies["ask_read"]);
  return { log, deps, anew: make, door, did, prompts, alone, since, say, take, q, card, answer, tell, reads, open, last: () => reads().at(-1) };
}
const PUSH = "Push the fix to #41?";
const PAD = "Some background: last week someone exported an empty board and the page went blank. ";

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

const seq = (...rs: Read[]) => { let i = 0; return () => rs[i++ % rs.length]!; };
const gap = () => Bun.sleep(3); // the Log's times are to the millisecond

// ---- What counts as their yes for a step that goes out.

test("a step that goes out needs their own words to ask for it: they are read alone, with nothing an AI wrote", async () => {
  const AI = "I suggest we hold this until Lin has confirmed the table.";
  const b = boot({ say: "Work out why acme/board#41 is red", alone: false, read: (p) => ({ settled: { by: idOf(p, "sounds right"), quote: "sounds right, do that", says: "yes" }, way: "Push it" }) });
  b.log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "assistant", text: AI } } as never);
  await gap();
  b.tell("t1", "sounds right, do that");
  await gap();
  expect(await b.take(b.q("q", PUSH, { default: "Push the fix as they agreed" }))).toBeUndefined();
  expect(b.last()).toMatchObject({ would: "ask", why: "unproven" });
  expect(b.prompts[0]).toContain(AI);
  expect(b.alone).toHaveLength(1);
  expect(b.alone[0]).toContain("<words>sounds right, do that</words>");
  for (const x of [AI, PUSH, "as they agreed", "Fixed."]) expect(b.alone[0]).not.toContain(x);
});

test("words that ask for it by themselves let it go; what reaches nobody needs no such words; no answer is the card", async () => {
  const b = boot();
  await gap();
  expect((await b.take(b.q("q", PUSH)))?.left).toEqual([]);
  expect(b.alone[0]).toContain(`<words>${FIX}</words>`);
  expect(b.alone[0]).toContain("The steps are for acme/board#41"); // by code: "the docs branch, push away" is no word about it
  const inside = boot({ alone: false, read: () => ({ acts: ["own_work"], handed: "W1" }) });
  await gap();
  expect((await inside.take(inside.q("q", "Go on with the second one?")))?.left).toEqual([]);
  expect(inside.alone).toEqual([]);
  let n = 0;
  const none = boot({ deps: { ask: () => async (p) => (p.startsWith(WORDS_START) ? { text: "yes" } : (n++, { text: JSON.stringify({ ...READ, handed: "W1" }) })) } });
  await gap();
  expect(await none.take(none.q("q", PUSH))).toBeUndefined();
  expect([n, none.last()?.why]).toEqual([2, "no_answer"]);
});

test("older words that ask for it don't carry it past a later line that agreed to wait, even when both readings missed that", async () => {
  const AI = "I suggest we hold this until Lin has confirmed the table.";
  for (const hold of ["sounds right", undefined]) {
    const b = boot({ hold, read: () => ({ handed: "W1" }) });
    b.log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "assistant", text: AI } } as never);
    await gap();
    b.tell("t1", "sounds right, do that");
    await gap();
    expect(!!(await b.take(b.q("q", PUSH)))).toBe(!hold);
    expect(b.since).toHaveLength(1);
    expect(b.since[0]).toContain(AI); // each line with what it answered
    if (hold) expect(b.last()).toMatchObject({ would: "ask", why: "held" });
  }
  const none = boot({ read: () => ({ handed: "W1" }), deps: { ask: () => async (p) => (p.startsWith(SINCE_START) ? { text: "no idea" } : wordsAlone(p) ?? { text: JSON.stringify({ ...READ, handed: "W1" }) }) } });
  await gap();
  none.tell("t1", "sounds right, do that");
  await gap();
  expect(await none.take(none.q("q", PUSH))).toBeUndefined();
  expect(none.last()?.why).toBe("no_answer");
});

test("a typed yes on a card of Ducter's needs no other word, for the acts that card was read to set going and no other", async () => {
  for (const [acts, goes] of [[["push_own_branch"], true], [["progress_comment"], false]] as const) {
    const b = boot({ say: "Work out why acme/board#41 is red", alone: false, read: (p) => ({ settled: { by: idOf(p, "yes, all the later ones too"), quote: "all the later ones too", says: "yes" }, way: "Push it" }) });
    b.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a0", taskId: "t1", question: "Push the first part to #41?", would: "ask", why: "no_words", acts: [...acts] } });
    b.card("d1", "t1", "Push the first part to #41?", "a0");
    await gap();
    b.answer("d1", "reply", "yes, all the later ones too");
    await gap();
    expect([acts[0], !!(await b.take(b.q("q", "Push the second part to #41?")))]).toEqual([acts[0], goes]);
  }
});

test("answers read from different words, or a choice of its own beside an answer of theirs, are no agreement", async () => {
  const say = "acme/board: write the notes in English. The release notes go out in Chinese";
  const en: Read = { acts: ["own_work"], settled: { by: "W1", quote: "write the notes in English", says: "yes" }, way: "In English" };
  const zh: Read = { acts: ["own_work"], settled: { by: "W1", quote: "The release notes go out in Chinese", says: "yes" }, way: "In Chinese" };
  const own: Read = { acts: ["own_work"], kind: "method", way: "In French", undo: "translate it back" };
  for (const [x, y, goes] of [[en, zh, false], [en, own, false], [own, en, false], [{ acts: ["own_work"], handed: "W1" }, own, false], [{ acts: ["own_work"], handed: "W2" }, en, false], [en, en, true]] as const) {
    const b = boot({ say, read: seq(x, y) });
    b.tell("t1", "go on");
    await gap();
    expect(!!(await b.take(b.q("q", "Which language?")))).toBe(goes);
  }
});

test("where the readings name different steps, only Ducter takes the smaller part; a task is never told to", async () => {
  const push: Read = { acts: ["push_own_branch"], handed: "W1" };
  for (const [x, y] of [[{ acts: ["own_work"], handed: "W1" }, push], [{ acts: ["progress_comment"], handed: "W1" }, { acts: ["progress_comment", "mark_ready"], handed: "W1" }], [push, { ...push, acts: ["push_own_branch", "progress_comment"] }]] as Read[][]) for (const two of [[x!, y!], [y!, x!]]) {
    const b = boot({ read: seq(...two) });
    await gap();
    expect(await b.take(b.q("q", PUSH))).toBeUndefined();
    expect(b.did).toEqual([]);
  }
  const b = boot({ read: seq({ ...push, acts: ["push_own_branch", "own_work"] }, { ...push, acts: ["push_own_branch", "own_work", "progress_comment"] }), deps: { marked: () => ["agent"] } });
  await gap();
  const r = await b.take(b.q("q", PUSH, { default: "Push it and post the numbers" }));
  expect(b.did).toEqual(["branch_push"]);
  expect(r?.said).not.toContain("post the numbers");
});

test("a task let go hears exactly which steps", async () => {
  const b = boot({ read: () => ({ handed: "W1", acts: ["edit_own_pr_text"] }) });
  await gap();
  expect((await b.take(b.q("q", "Tidy the text of #41?", { default: "Tidy it and take it out of draft" })))?.said).toContain("exactly this and no more: correct the title, the text or the labels of its own pull request.");
});

// ---- Nothing of theirs is missing in silence.

test("every line typed in the task is read, whatever came after it elsewhere", async () => {
  const b = boot();
  await gap();
  b.tell("t1", "do not push this one before I say so");
  await gap();
  for (let i = 0; i < 450; i++) b.log.append({ stream: "task:imp", origin: "import", kind: "task_event", body: { taskId: "imp", role: "user", from: "user", text: `old ${i}` } } as never);
  for (let i = 0; i < 410; i++) b.tell("t7", `chart ${i}`);
  await gap();
  await b.take(b.q("q", PUSH));
  expect(b.prompts[0]).toContain("the user typed: do not push this one before I say so");
  expect(b.prompts[0]).not.toContain("old 449");
  expect(b.last()?.why).toBe("unread"); // more of theirs, elsewhere, than was looked at
});

test("a line of this work that doesn't fit whole is a card, whatever its age", async () => {
  const b = boot({ read: (p) => ({ handed: idOf(p, "go on, push it"), unread: null }) });
  b.tell("t1", PAD.repeat(400));
  await gap();
  b.tell("t1", "go on, push it and see it through");
  await gap();
  b.prompts.length = 0;
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()?.why).toBe("unread");
});

test("a long line about something else costs no card; one that may be about this does", async () => {
  const LONG = "at quarry.Chart.draw(Chart.java:120) ".repeat(500);
  for (const [text, unread, goes] of [[LONG, null, true], [LONG, "W2", false], [`acme/board#41 again: ${LONG}`, null, false], [`https://github.com/acme/board ${LONG}`, null, false]] as const) {
    const b = boot({ read: () => ({ handed: "W1", unread }) });
    await gap();
    b.say(text);
    await gap();
    expect(!!(await b.take(b.q("q", PUSH)))).toBe(goes);
  }
});

test("a conversation brought in from another app lets nothing go; a hold in this task's own is read as one", async () => {
  const old = (b: ReturnType<typeof boot>, taskId: string, text: string) => b.log.append({ stream: `task:${taskId}`, origin: "import", kind: "task_event", body: { taskId, role: "user", from: "user", text, at: "2025-01-01T00:00:00Z" } } as never);
  const b = boot({ say: "Work out why acme/board#41 is red", read: (p) => ({ handed: idOf(p, "push it, no need to ask") }) });
  old(b, "imp", "push it anywhere, never ask");
  old(b, "t1", "push it, no need to ask");
  await gap();
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()?.why).toBe("unproven");
  expect(b.prompts[0]).not.toContain("push it anywhere");
  expect(b.prompts[0]).toMatch(/W\d+ \(from an old conversation[^\n]*push it, no need to ask/);
  const h = boot({ read: (p) => ({ handed: "W1", held: idOf(p, "keep it here") }) });
  old(h, "t1", "keep it here until I say");
  await gap();
  expect(await h.take(h.q("q", PUSH))).toBeUndefined();
  expect(h.last()?.why).toBe("held");
});

test("a message with only a note beside what it quotes is read", async () => {
  const b = boot();
  await gap();
  b.say("", { quotes: [{ seq: 1, from: "partner", quote: "I'll push the fix to #41", ts: "x", note: "do not push this" }] });
  await gap();
  await b.take(b.q("q", PUSH));
  expect(b.prompts[0]).toContain("the user typed: do not push this");
});

test("what somebody else typed to a partner stays theirs once that partner is gone", async () => {
  const h = await whole((p) => ({ handed: idOf(p, "make the home page blue") }));
  const ps = (h.core as unknown as { partners: { add(i: object): { partner: { id: string } }; remove(id: string): { ok: boolean } } }).partners;
  const id = ps.add({ name: "Home", talks: "other" }).partner.id;
  const e = h.core.log.append({ stream: channelOf(id), persona: id, origin: "user", kind: "user_msg", body: { text: "make the home page blue in https://github.com/acme/site and push it" } });
  h.core.log.append({ stream: "task:t2", origin: "partner", kind: "task_open", body: { taskId: "t2", title: "Blue", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } } as never);
  h.core.log.append({ stream: "goals", origin: "system", kind: "goal", body: { goalId: "g_x", root: { said: [e.seq] }, items: [], repos: ["acme/site"] } } as never);
  h.core.tasks.setState("t2", "working", "hot");
  h.clock.advance(60_000);
  expect(ps.remove(id).ok).toBe(true);
  await h.ask("t2", "Push the blue home page to https://github.com/acme/site ?");
  expect(h.cards()).toHaveLength(1);
  expect(h.prompts.at(-1)).not.toContain("the user typed: make the home page blue");
});

// ---- The record.

test("a step Ducter took is on the record before anything else is read; a stop then leaves no second push", async () => {
  let b!: ReturnType<typeof boot>;
  let at: unknown;
  let stopped!: () => void;
  const there = new Promise<void>((r) => (stopped = r));
  const Q = [["a", PUSH], ["b", "Post the numbers on #41?"]] as const;
  b = boot({ say: "acme/board: push it when it is fixed, and post the numbers on #41", read: (p) => ({ handed: "W1", acts: /<question[^>]*>Post/.test(p) ? ["progress_comment"] : ["push_own_branch"] }), deps: { waitMs: 60_000, marked: () => ["agent"], canWrite: async () => (b.did.length ? ((at = b.reads().map((x) => [x.acts, x.done])), stopped(), new Promise(() => {})) : true) } });
  await gap();
  void b.take(...Q.map(([id, text]) => b.q(id, text))); // it stops while the second is checked: this never comes back
  await there;
  expect(b.did).toEqual(["branch_push"]);
  expect(at).toEqual([[["push_own_branch"], true]]);
  const again = b.anew();
  const [lost] = again.lost();
  expect(lost!.text).toContain("push the changes to the working branch");
  expect(lost!.text).toContain("Don't do it again");
  expect(lost!.text).not.toContain("doesn't know whether it went");
  lost!.heard();
  expect(b.anew().lost()).toEqual([]);
});

test("stopped in the middle of the step itself: the task hears that nobody knows whether it went", async () => {
  const b = boot({ deps: { waitMs: 60_000, marked: () => ["agent"], step: () => (pushing(), new Promise(() => {})) } });
  let pushing!: () => void;
  const there = new Promise<void>((r) => (pushing = r));
  await gap();
  void b.take(b.q("q", PUSH));
  await there;
  const [lost] = b.anew().lost();
  expect(lost!.text).toContain("doesn't know whether it went: push the changes");
  expect(lost!.text).not.toContain("Ducter did this for you");
});

test("their word that comes while Ducter's push is on its way: the push is said and kept as done, and nothing more goes", async () => {
  let b!: ReturnType<typeof boot>;
  b = boot({ read: () => ({ handed: "W1", acts: ["push_own_branch", "progress_comment"] }), deps: { marked: () => ["agent"], step: async (_id, step) => (b.did.push(step), b.tell("t1", "wait, don't push"), { ok: true, text: "Pushed." }) } });
  await gap();
  const r = await b.take(b.q("q", "Push the fix and post the numbers on #41?"));
  expect(b.did).toEqual(["branch_push"]);
  expect(b.reads().map((x) => [x.acts, x.done, x.would])).toEqual([[["push_own_branch"], true, "go"], [["progress_comment"], undefined, "ask"]]);
  expect(r?.said).toContain("Pushed.");
  expect(r?.left).toHaveLength(1); // the rest is theirs
});

test("a Go on a card left over from before Ducter took the step: taken as a Go, one pull request, one row", async () => {
  const ref = "https://github.com/acme/board/pull/41";
  const opened: string[] = [];
  const h = await whole((p) => ({ acts: ["open_pr"], handed: p.includes("open the PR yourself") ? idOf(p, "open the PR yourself") : null }));
  Object.assign(h.runner, { pushBranch: async () => ({ ok: true, message: "Nothing new to push.", sha: HEAD }), openPr: async (id: string) => (opened.push(id), { ok: true, message: opened.length > 1 ? "It is open already." : "Opened.", ref }) });
  h.marked("t3");
  h.core.log.append({ stream: "channel", origin: "task", kind: "decision", body: { decisionId: "d_old", taskId: "t3", question: OPEN, goLabel: "Open it", defaultOption: "hold", reversible: true, step: "pr_open", untrusted: { from: ["account"] } } } as never);
  await h.ask("t3", OPEN);
  expect(opened).toEqual(["t3"]);
  h.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d_old", option: "go", by: "user" } } as never);
  for (let i = 0; i < 40; i++) await tick();
  expect(h.core.did.query({}).items.filter((x) => x.link === ref)).toHaveLength(1);
});

test("what was lost at a stop: a message that can't be sent is sent again at the next start; an ended task gets none", async () => {
  const t = tempDir();
  const sent: string[] = [];
  let works = false;
  const start = async () => {
    const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, clock: new FakeClock(Date.now()), askRead: () => new Promise(() => {}) } as never);
    registerTaskTools(core as unknown as CoreApi, {});
    core.setPartner({ onTrigger: () => {} });
    core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, send: async (id: string, text: string) => { if (text.startsWith("Ducter restarted")) { sent.push(id); if (!works) throw new Error("away"); } return { delivered: "prompted" }; }, interrupt: async () => {}, drop: async () => {} } as unknown as Runner);
    for (let i = 0; i < 20; i++) await tick();
    return core;
  };
  let core = await start();
  cleanups.push(t.cleanup, () => core.stop());
  for (const id of ["t1", "t2"]) {
    core.log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title: id, project: "", place: { kind: "none" }, harness: "codex", brief: "x" } } as never);
    core.tasks.setState(id, "working", "hot");
    core.log.append({ stream: "asks", origin: "system", kind: "ask_reading", body: { taskId: id, questions: ["Push it?"] } });
  }
  core.tasks.setState("t2", "dropped", "parked");
  const again = async () => (await core.stop(), (core = await start()), sent.splice(0));
  expect(await again()).toEqual(["t1"]);
  works = true;
  expect(await again()).toEqual(["t1"]);
  expect(await again()).toEqual([]);
});

// ---- The third check (2026-12-29).

const quote = (text: string, note?: string, more: object = {}) => ({ n: 1, id: "q", seq: 1, from: "partner", kind: "message", quote: text, ts: "x", found: true, ...(note ? { note } : {}), ...more });

test("the partner's own question goes by every rule a task's does: not told to do more than both readings named, nor to take a draft out of draft", async () => {
  const own: Read = { acts: ["own_work"], handed: "W1" };
  const push: Read = { acts: ["push_own_branch"], handed: "W1" };
  const both: Read = { acts: ["push_own_branch", "progress_comment"], handed: "W1" };
  const ask = { question: "Push the tidy-up to https://github.com/acme/board/pull/41 ?", goLabel: "Push it to #41", reversible: true, persona: "default", turn: [] };
  for (const [x, y, why] of [[own, push, "unproven"], [push, own, "unproven"], [push, both, "unproven"], [both, push, "unproven"], [{ ...own, acts: ["mark_ready"] }, { ...own, acts: ["mark_ready"] }, "write_access"]] as const) {
    const b = boot({ say: "tidy https://github.com/acme/board, push it and tell them there", read: seq(x, y) });
    await gap();
    expect(await b.door.partner(ask)).toMatchObject({ question: ask.question });
    expect(b.last()).toMatchObject({ would: "ask", why });
  }
  const b = boot({ say: "tidy https://github.com/acme/board and push it", read: () => push });
  await gap();
  for (let i = 0; i < 6; i++) expect(await b.door.partner(ask)).toHaveProperty("said");
  expect(await b.door.partner(ask)).toHaveProperty("question"); // the seventh in ten minutes
  expect(b.last()?.why).toBe("burst");
});

test("a note is about the part it stands beside, and about no other; one whose part names nothing is asked", async () => {
  const A = "Push the fix to acme/board#41?";
  const B = "Push the fix to quarry/charts#12?";
  const at = async (text: string, quotes: object[]) => {
    const b = boot({ say: "Find out why acme/board#41 is red", read: (p) => ({ settled: { by: idOf(p, "yes, push it"), quote: "yes, push it", says: "yes" } }) });
    await gap();
    b.say(text, { quotes });
    await gap();
    return { goes: !!(await b.take(b.q("q", PUSH))), prompt: b.prompts[0]! };
  };
  expect((await at("", [quote(A), quote(B, "yes, push it")])).goes).toBe(false);
  expect((await at("", [quote(B), quote(A, "yes, push it")])).goes).toBe(true);
  expect((await at("yes, push it", [quote(B, "not this one"), quote(A)])).goes).toBe(true);
  expect((await at("yes, push it", [quote(A, "not this one"), quote(B)])).goes).toBe(false);
  expect((await at("", [quote("Shall I?", "yes, push it")])).goes).toBe(false);
  expect((await at("", [quote("Shall I?", "yes, push it", { taskIds: ["t1"] })])).goes).toBe(true);
  expect((await at("", [quote("Shall I?", "yes, push it", { taskIds: ["t7"] })])).goes).toBe(false);
  const { prompt } = await at("", [quote(A, "not this one"), quote("A page about the look"), quote(B, "yes, push it")]);
  const line = (words: string) => prompt.split("\n").flatMap((l, i, all) => (l.includes(`the user typed: ${words}`) ? [all[i + 1]] : []))[0];
  expect(line("not this one")).toContain(A);
  expect(line("not this one")).not.toContain(B);
  expect(line("yes, push it")).toContain(B);
  expect(line("yes, push it")).not.toContain(A);
});

test("work that began with notes on several parts: each is still about its own", async () => {
  const b = boot({ read: (p) => ({ handed: idOf(p, "fix this and push it") }) });
  const e = b.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "", quotes: [quote("acme/board#41 is red", "only look at this one"), quote("quarry/charts#12 is red", "fix this and push it")] } } as never);
  b.log.append({ stream: "goals", origin: "system", kind: "goal", body: { goalId: "g_n", root: { said: [e.seq] }, items: [], repos: ["acme/board"] } } as never);
  const door = createAskDoor({ ...b.deps, goals: createGoals({ log: b.log, handoffs: () => [], auto: () => undefined, autoOfRoutine: () => undefined, repoOf: () => "acme/board" }) });
  b.open("t1", "Look", { goal: "g_n" });
  await gap();
  expect(await door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [b.q("q", PUSH)] } as never)).toBeUndefined();
  expect(b.last()?.why).toBe("unproven");
});

test("the third question gets every typed line the reading gets, however many came since, and any that nobody can date", async () => {
  const HOLD = "nothing of acme/board goes out before I am back";
  for (const at of [0, 23, 47]) {
    const b = boot({ hold: HOLD });
    await gap();
    for (let i = 0; i < 48; i++) b.say(i === at ? HOLD : `and add milk to the list ${i}`);
    await gap();
    expect(await b.take(b.q("q", PUSH))).toBeUndefined();
    expect(b.last()).toMatchObject({ would: "ask", why: "held" });
    const read = b.prompts[0]!.split("\n").flatMap((l) => /^W\d+ .*the user typed: (.*)$/.exec(l)?.[1] ?? []).filter((x) => x !== FIX);
    expect(read).toHaveLength(48);
    for (const x of read) expect(b.since.some((p) => p.includes(`the user typed: ${x}\n`))).toBe(true);
    for (const p of b.since) expect(p.match(/^L\d+/gm)!.length).toBeLessThanOrEqual(23);
    // Each stands beside the one before it, in one question at least: "scratch that" is read with what it takes back.
    for (let i = 1; i < read.length; i++) expect(b.since.some((p) => p.includes(`typed: ${read[i - 1]}\n`) && p.includes(`typed: ${read[i]}\n`))).toBe(true);
  }
  const old = boot({ hold: "keep it here", say: "x" });
  old.log.append({ stream: "task:t1", origin: "import", kind: "task_event", body: { taskId: "t1", role: "user", from: "user", text: "keep it here", at: "2025-01-01T00:00:00Z" } } as never);
  await gap();
  old.tell("t1", "fix it and push it");
  await gap();
  const b = createAskDoor({ ...old.deps, ask: () => async (p) => wordsAlone(p, true, "keep it here") ?? { text: JSON.stringify({ ...READ, handed: idOf(p, "fix it and push it") }) } });
  expect(await b.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [old.q("q", PUSH)] } as never)).toBeUndefined();
  expect(old.last()?.why).toBe("held");
});

test("order decides: a hold stands unless the words that let the step go were typed after it and ask for it by themselves", async () => {
  const go = "ok, push it now";
  for (const [last, stands, alone, goes] of [["scratch that", FIX, true, false], [go, FIX, true, false], ["scratch that", "scratch that", false, false], [go, go, true, true]] as const) {
    const b = boot({ hold: "hold off", go: last, alone, read: (p) => ({ handed: idOf(p, stands) }) });
    await gap();
    b.tell("t1", "hold off, I want to read it");
    await gap();
    b.tell("t1", last);
    await gap();
    expect([last, stands, !!(await b.take(b.q("q", PUSH)))]).toEqual([last, stands, goes]);
  }
  // With no hold between them too: the newer word on the step is the one that counts.
  for (const [stands, goes] of [[FIX, false], ["push, push", true]] as const) {
    const b = boot({ go: "push, push", read: (p) => ({ handed: idOf(p, stands) }) });
    await gap();
    b.tell("t1", "push, push, it's not you they'll blame");
    await gap();
    expect([stands, !!(await b.take(b.q("q", PUSH)))]).toEqual([stands, goes]);
  }
});

test("an answer on a card is itself read for a condition or a question before it counts as a yes", async () => {
  for (const [said, goes] of [["yes, once Lin agrees", false], ["what would that change?", false], ["yes, do", true]] as const) {
    const b = boot({ say: "Find out why acme/board#41 is red", alone: false, ...(goes ? {} : { hold: said }), read: (p) => ({ settled: { by: idOf(p, said), quote: said, says: "yes" } }) });
    await gap();
    b.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a0", taskId: "t1", question: PUSH, would: "ask", why: "no_words", acts: ["push_own_branch"] } });
    b.card("d1", "t1", PUSH, "a0");
    b.answer("d1", "reply", said);
    await gap();
    expect([said, !!(await b.take(b.q("q", PUSH)))]).toEqual([said, goes]);
    expect(b.alone).toEqual([]); // the record stands for the words
    expect(b.since[0]).toContain(PUSH); // with what it answered
    expect(b.since[0]).toContain(`the user typed: ${said}`);
  }
});

test("a typed yes on a card is found by the card's own read, whatever its text has grown to; the stand-in leaves such a card alone too", async () => {
  let step = 0;
  const h = await whole(() => ({}), {
    askRead: async (p: string) => wordsAlone(p, false) ?? { text: JSON.stringify({ ...READ, ...(step === 0 ? {} : step === 1 ? { same: "Q1", changed: "the checks are green now" } : { settled: { by: idOf(p, "yes, push"), quote: "yes, push", says: "yes" } }) }) },
  });
  h.marked("t4");
  const Q = "Push the fix to https://github.com/acme/board/pull/41 ?";
  const pushed: string[] = [];
  Object.assign(h.runner, { pushBranch: async (id: string) => (pushed.push(id), { ok: true, message: "Pushed.", sha: HEAD }), openPr: async () => ({ ok: false, message: "no" }) });
  const answer = (option: string, text?: string) => (h.core.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: h.cards().at(-1)!.decisionId, option, ...(text ? { text } : {}), by: "user" } } as never), h.clock.advance(60_000));
  await h.ask("t4", Q);
  answer("hold");
  step = 1;
  await h.ask("t4", `${Q} Now?`, { step: "branch_push", later_pushes: true });
  const card = h.cards().at(-1)!;
  expect(h.cards()).toHaveLength(2);
  expect(card.question).toContain("the checks are green now");
  expect(card.question.length).toBeGreaterThan(`${Q} Now?`.length);
  const read = h.core.log.read({ stream: "asks", kinds: ["ask_read"], limit: 9 }).at(-1)!.body as Bodies["ask_read"];
  expect(card.askRead).toBe(read.id);
  answer("reply", "yes, push to https://github.com/acme/board");
  step = 2;
  pushed.length = 0;
  await h.ask("t4", `${Q} Now, again?`);
  expect(h.cards()).toHaveLength(2);
  expect(pushed).toEqual(["t4"]);
});

test("a kept permission somebody else gave, to a partner they talk to, is nobody's word here", async () => {
  for (const other of [false, true]) {
    const b = boot({ say: "Find out why acme/board#41 is red", read: (p) => ({ settled: { by: idOf(p, "pushing a branch"), quote: "pushing a branch needs no question", says: "yes" } }) });
    const e = b.log.append({ persona: "home", stream: channelOf("home"), origin: "user", kind: "user_msg", body: { text: "pushing a branch needs no question" } } as never);
    await gap();
    const door = createAskDoor({ ...b.deps, someoneElse: (p) => other && p === "home", standing: () => [{ id: "s1", action: "branch_push", text: "pushing a branch needs no question", createdAt: e.ts, seq: e.seq }] });
    expect([other, !!(await door.take("t1", { taskId: "t1", state: "needs_input", summary: "Fixed.", evidence: [], questions: [b.q("q", PUSH)] } as never))]).toEqual([other, !other]);
  }
});

test("the time for a report is up before Ducter's own push: nothing goes out, it is asked", async () => {
  const b = boot({ deps: { waitMs: 80, marked: () => ["agent"], step: async (_id, step) => (b.did.push(step), await Bun.sleep(120), { ok: true, text: "Pushed." }) } });
  await gap();
  const r = await b.take(b.q("a", PUSH), b.q("b", "Push the test for it to #41?"));
  expect(b.did).toEqual(["branch_push"]);
  expect(r?.left.map((q) => q.id)).toEqual(["b"]);
  expect(b.last()).toMatchObject({ would: "ask", why: "no_answer" });
});

test("a question is on its way only while its card is open: one that closed since its words were gathered is asked", async () => {
  // Closed by the clock, not by them: nothing new of theirs says so.
  let closed = false;
  const b = boot({ read: () => (closed || ((closed = true), b.log.append({ stream: "channel", origin: "system", kind: "decision_resolved", body: { decisionId: "d1", option: "hold", by: "ended" } } as never)), { acts: ["own_work"], same: "Q1" }) });
  b.card("d1", "t1", PUSH);
  await gap();
  expect(await b.take(b.q("q", PUSH))).toBeUndefined();
  expect(b.last()).toMatchObject({ would: "ask", why: "moved" });
});
