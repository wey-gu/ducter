// D1222 beside D1221 and D1214, and what an independent check asked for after it: what the read never
// touches, the few ways round it taken out, and a question lost to a restart. Every name is made up.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Runner } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { askVerdict, type AskFacts, type AskPacket, type AskWords } from "../src/ask-gate.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { plainShape } from "../src/decisions.ts";
import { boot, FILE, OLD, reading, settle } from "./auto-words-home.ts";
import { tempDir, tick } from "./helpers.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const temp = () => ((t) => (cleanups.push(t.cleanup), t.dir))(tempDir());
const READ = { acts: ["push_own_branch"], handed: null, settled: null, held: null, same: null, changed: null, can: "asker", kind: "step", way: null, undo: null, outside: false, finding: false, theirs: false, limit: false };
const w = (x: Partial<AskWords>): AskWords => ({ id: "log:1", at: "2026-12-01T00:00:00Z", text: "", ...x });
const packet = (x: Partial<AskPacket> = {}): AskPacket => ({ at: "2026-12-02T00:00:00Z", question: "Push the fix to #41?", does: "Push", asker: "task", findings: [], chain: [], own: [w({ text: "Fix acme/board#41" })], asked: [], ...x });
const facts: AskFacts = { repos: ["acme/board"], items: ["acme/board#41", "acme/board#52"] };
const would = (r: object, p: Partial<AskPacket> = {}, f: Partial<AskFacts> = {}) => askVerdict(JSON.stringify({ ...READ, ...r }), packet(p), { ...facts, ...f }).would;

test("nothing goes round the read to save a tap", () => {
  expect(would({ handed: "W1" })).toBe("go");
  // Their open card names #41: a question that names this task's other pull request isn't on its way.
  const open = { id: "d1", at: "", question: "Push the fix to #41?", mine: true as const };
  expect(would({ same: "Q1" }, { asked: [open] })).toBe("waiting");
  expect(would({ same: "Q1" }, { asked: [open], question: "Push the fix to #52?" })).toBe("ask");
  // Work that carries another agent's words stands on what is tied to it, not on words that name the same number.
  expect(would({ handed: "W1" }, {}, { marked: ["agent"] })).toBe("ask");
  expect(would({ handed: "W1" }, { own: [w({ text: "Fix #41", tied: true })] }, { marked: ["agent"] })).toBe("go");
  // The Go that opened the work covers what its card named, not what the task looks after since.
  const go = [w({ tap: ["acme/board#41"], on: "Fix #41?", tied: true })];
  expect(would({ handed: "W1" }, { own: go })).toBe("go");
  expect(would({ handed: "W1" }, { own: go, question: "Push the fix to #52?" })).toBe("ask");
  expect(would({ settled: { by: "W1", quote: null, says: "yes" } }, { own: go })).toBe("ask");
  // Words read as settling it that don't say so aren't made good by a hand-over.
  expect(would({ handed: "W1", settled: { by: "W1", quote: "push whatever", says: "yes" } })).toBe("ask");
  // What they typed on a card answers that card; it hands no work over.
  expect(would({ acts: ["own_work"], handed: "W1" }, { own: [w({ text: "fine", on: "Which colour?", reply: true })] })).toBe("ask");
});

test("a safeguard's question they answered in words is kept back only as the same task's same question", () => {
  const told = "Do it the safe way. ".repeat(60);
  const before = { id: "d1", at: "", question: "Skip the last look on #41?", answer: "the user: …", told, mine: true as const };
  const r = { acts: ["widen_permission_or_skip_check"], same: "Q1" };
  const q = { question: "Leave out the last look on #41?", asked: [before] };
  expect(askVerdict(JSON.stringify({ ...READ, ...r }), packet(q), facts)).toMatchObject({ would: "asked", answer: told });
  expect(would(r, { ...q, question: "Leave out the last look on #52?" })).toBe("ask");
  expect(would(r, { ...q, asked: [{ ...before, mine: undefined }] })).toBe("ask"); // another task's
  expect(would(r, { ...q, asker: "partner" })).toBe("ask");
  expect(would({ ...r, changed: "a new fact" }, q)).toBe("ask");
});

/** A home with one task at work, on a data folder that may outlive it. */
function home(dir: string, askRead: () => Promise<{ text: string }>, o: object = {}) {
  const sent: { id: string; text: string }[] = [];
  const core = startCore({ dataDir: dir, port: 0, push: false, batchMs: 5, clock: new FakeClock(Date.now()), askRead, ...o } as never);
  registerTaskTools(core as unknown as CoreApi);
  core.setPartner({ onTrigger: () => {} });
  const run = () => core.setRunner({ harness: { start: async () => ({}), available: async () => [] }, send: async (id: string, text: string) => (sent.push({ id, text }), { delivered: "prompted" as const }), interrupt: async () => {}, drop: async () => {} } as unknown as Runner);
  const ask = (text: string) => core.mcp.call({ role: "task", taskId: "t1" }, "report_to_main", { state: "needs_input", summary: "One is fixed.", evidence: [], questions: [{ text, blocking: true, default: "Fix it", reversible: true }] });
  const open = () => {
    core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "Fix the export of acme/board" } });
    core.log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix the export", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
    core.tasks.setState("t1", "working", "hot");
  };
  return { core, sent, run, ask, open };
}

test("a question being read when Ducter stops: its task hears nobody has it, once, and one that was asked hears nothing", async () => {
  const dir = join(temp(), "data");
  const whole = "Shall I fix the second crash too?";
  const a = home(dir, () => new Promise(() => {}));
  a.run();
  a.open();
  void a.ask(whole).catch(() => {});
  for (let i = 0; i < 20; i++) await tick();
  await a.core.stop();
  const b = home(dir, async () => ({ text: JSON.stringify({ ...READ, acts: ["spend"] }) }));
  b.run();
  expect(b.sent).toHaveLength(1);
  expect(b.sent[0]).toMatchObject({ id: "t1" });
  expect(b.sent[0]!.text).toContain(whole);
  expect(b.sent[0]!.text).toContain("report it again");
  await b.ask(whole); // it asks again, and now it is a card
  for (let i = 0; i < 20; i++) await tick();
  expect(b.core.log.read({ kinds: ["decision"], limit: 9 })).toHaveLength(1);
  await b.core.stop();
  const c = home(dir, async () => ({ text: "{}" }));
  c.run();
  expect(c.sent).toEqual([]);
  await c.core.stop();
});

test("Done for you counts what changed; what was only decided is said apart", async () => {
  let r: object = {};
  const h = home(join(temp(), "data"), async () => ({ text: JSON.stringify({ ...READ, ...r }) }));
  cleanups.push(() => h.core.stop());
  h.run();
  h.open();
  for (const x of [
    { acts: ["own_work"], handed: "W1" },
    { acts: ["own_work"], kind: "method", way: "Check for null in the exporter", undo: "revert it" },
    { acts: ["own_work"], settled: { by: "W1", quote: "Fix the export", says: "no" } },
  ]) (r = x), await h.ask("Go on this way?");
  const put = (id: string, x: Partial<Bodies["ask_read"]>) => h.core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id, taskId: "t1", question: "Do it?", would: "go", why: "handed", ...x } as Bodies["ask_read"] });
  put("a2", { does: "Hand it to the reviewer", acts: ["hand_to_own_agent"] });
  expect(h.core.did.query({}).counts).toEqual({});
  expect(h.core.did.query({}).items.some((i) => i.letGo)).toBe(false);
  // Ducter did it, so it went; the pull request it opened for that is the same card.
  const link = "https://github.com/acme/board/pull/41";
  h.core.log.append({ stream: "channel", origin: "system", kind: "job_status", body: { jobId: "pr_t1", taskId: "t1", state: "done", text: "opened", act: "open_pr", ref: link } });
  expect(h.core.did.query({}).counts).toEqual({ changed: 1 });
  put("a1", { does: "Open the pull request", acts: ["open_pr"], done: true, ref: link });
  // The task was told to, and nobody saw it: let go, never sent; the same where nobody noted what a yes does.
  put("a3", { does: "Post the results on #41", acts: ["progress_comment"] });
  put("a4", { would: "answer", why: "settled", does: "Post them again", acts: [] });
  const all = h.core.did.query({});
  expect(all.items).toHaveLength(7);
  expect(all.counts).toEqual({ sent: 1 });
  expect(all.items.filter((i) => !i.decided).map((i) => [i.kind, i.line])).toEqual([["sent", "Open the pull request"]]);
  expect(all.items.filter((i) => i.letGo).map((i) => [i.kind, i.decided, i.line]).sort()).toEqual([["changed", true, "Post the results on #41"], ["changed", true, "Post them again"]]);
  expect(h.core.did.query({ kinds: ["changed"] }).items).toEqual([]);
});

test("an Auto's words or settings card is the person's Go: no read, no stand-in, no kept permission, no clock answers it", async () => {
  const b = boot(temp(), reading({ wide: "退款" }));
  b.core.settings.set({ handedGo: true });
  const k = await b.make();
  b.task("t1");
  b.answered("t1");
  b.report("t1", FILE, `${OLD}\n\n退货单直接退款。`);
  expect(await b.call({ id: k.keepId, words: { task: "t1", file: FILE } })).toMatchObject({ asked: true });
  const card = b.cards()[0]!;
  expect(card.keep).toMatchObject({ ask: "words" });
  const set: Bodies["decision"] = { ...card, decisionId: "d_set", keep: { id: k.keepId, title: k.title, ask: "set", set: { change: { everyMinutes: 5 }, edits: [] } } };
  b.core.log.append({ stream: "channel", origin: "system", kind: "decision", body: set });
  for (const d of [card, set]) {
    expect(plainShape(d)).toBe(false);
    expect(plainShape({ ...d, taskId: "t1" })).toBe(false);
    expect(d.defaultOption).toBe("hold");
    expect(d.defaultAt).toBeUndefined();
    expect(() => b.core.decisions.goOnTheirWord(d.decisionId, { said: "直接发", action: "pr_open", standing: "s" } as never)).toThrow();
  }
  // "Ask me first", said and taken back, moves nothing on them.
  b.core.standing.hear("f1", { kind: "grant", action: "ask_first", quote: "先问我" }, new Date().toISOString());
  b.core.standing.hear("f2", { kind: "revoke", action: "ask_first", quote: "不用了" }, new Date().toISOString());
  await settle();
  expect(b.core.log.read({ stream: "asks", kinds: ["ask_read"], limit: 9 })).toEqual([]);
  expect(b.core.decisions.openIds().sort()).toEqual([card.decisionId, set.decisionId].sort());
  expect(b.now(k.keepId).said).not.toContain("退款");
  // Nor on a home where the stand-in answers: it reads a plain question, and never these.
  const seen: string[] = [];
  const h = home(join(temp(), "data"), async () => ({ text: "{}" }), { standInAsk: async (x: unknown) => (seen.push(JSON.stringify(x)), { text: "{}" }) });
  cleanups.push(() => h.core.stop());
  h.run();
  h.open();
  h.core.settings.set({ handedGo: false });
  for (const d of [card, set]) for (const more of [{}, { taskId: "t1" }]) h.core.log.append({ stream: "channel", origin: "system", kind: "decision", body: { ...d, ...more, decisionId: `${d.decisionId}${"taskId" in more}` } });
  for (let i = 0; i < 20; i++) await tick();
  expect(seen).toEqual([]);
  await h.ask("Fix the second crash too?");
  for (let i = 0; i < 20; i++) await tick();
  expect(seen).toHaveLength(1);
});
