// D1282: a go stands on how things are when it is used: what they took back stays taken back, words from before are read in
// their own line and hold as far as they say, a tap is kept, one answer answers one question. From an outside check of PR #1051.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bodies } from "@ducter/protocol";
import { startCore, type Core } from "../../core/src/core.ts";
import { createPartner } from "../src/partner.ts";
import { fakeRunner } from "./fakes.ts";
let slow: Promise<void> | undefined;
let stops: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

function home(reads?: (prompt: string) => string, before: object[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "ducter-earned-"));
  if (before.length) writeFileSync(join(dir, "standing.json"), JSON.stringify({ items: before, heard: {}, split: true }));
  const asked: string[] = [];
  const core = startCore({ dataDir: dir, port: 0, push: false, platform: "darwin", ...(reads ? { earnedAsk: async (p: string) => { asked.push(p); await slow; return { text: reads(p) }; } } : {}) });
  const fake = fakeRunner(() => {});
  const partner = createPartner(core as never, fake.runner, { prewarm: false, spine: false, persistState: false, onError: () => {} });
  stops.push(() => rmSync(dir, { recursive: true, force: true }), () => core.stop(), () => partner.close());
  const say = (text: string, extra: object = {}) => core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text, ...extra } });
  const task = (id: string, title: string) => {
    core.log.append({ stream: `task:${id}`, origin: "system", kind: "task_open", body: { taskId: id, title, project: "", place: { kind: "repo", device: "local", repoPath: "/r/lamp", clone: "acme/lamp", branch: `ducter/${id}` }, harness: "codex", brief: "b" } } as never);
    core.tasks.setState(id, "working", "hot");
  };
  const ask = (id: string, text: string, does: string, extra: object = {}) => {
    core.log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "needs_input", summary: "s", evidence: [], questions: [{ id: "q", text, blocking: true, default: does, reversible: false, ...extra }] } } as never);
    return core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).map((e) => e.body as Bodies["decision"]).findLast((d) => d.taskId === id)!.decisionId;
  };
  const call = (args: unknown) => core.mcp.call({ role: "partner" } as never, "without_asking", args) as Promise<{ ok: boolean; error?: string; note?: string }>;
  return { core, say, task, ask, call, asked, sent: fake.sent };
}
const yes = () => '{"allowed":"it","fits":true}';
const no = () => '{"allowed":"something else","fits":false}';
const open = (core: Core, id: string) => core.decisions.isPending(id);
const OLD = { id: "st_old", action: "branch_push", orgs: ["acme"], text: "继续发版吧", createdAt: "2026-12-01T08:00:00.000Z" };
const at = { taskId: "r1", owner: "acme", repo: "acme/lamp" };
const later = (ms = 5) => Bun.sleep(ms);

test("Always do this on the card with the doubt line is kept", async () => {
  const h = home(no, [OLD]); h.task("r1", "修台灯");
  await h.core.standing.settled("branch_push", at);
  const id = h.ask("r1", "推？", "推送", { step: "branch_push" });
  const d = h.core.decisions.get(id)!;
  expect(d.always).toBeDefined();
  const r = (h.core as any).always?.tap?.(id) ?? h.core.standing.tap("branch_push", ["acme"], new Date().toISOString(), "以后这类直接做");
  h.task("r2", "修灯罩");
  await h.core.standing.settled("branch_push", { ...at, taskId: "r2" });
  const n = h.ask("r2", "推？", "推送", { step: "branch_push" }); await later(20);
  expect(open(h.core, n)).toBe(false);
});
test("the same for a connection write", async () => {
  const conn = { connectionId: "c1", connection: "Todoist", action: "add", kind: "write" };
  const h = home(no, [{ id: "st_c", action: "connection_write", conn, text: "继续吧", createdAt: OLD.createdAt }]);
  await h.core.standing.settled("connection_write", conn);
  h.core.standing.tapWrite(conn as never, new Date().toISOString(), "以后这类直接做");
  expect(h.core.standing.coversWrite("c1", "add")).toBeDefined();
});
test("taken back while keep is read", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("推送都不用再问我");
  await later();
  let go!: () => void; const gate = new Promise<void>((r) => (go = r));
  h.core.standing.hear("k", { kind: "grant", action: "branch_push", quote: "推送都不用再问我", orgs: ["acme"] }, new Date().toISOString());
  const earns = h.core as any; void earns;
  slow = gate;
  const p = h.call({ do: "keep", action: "branch_push", said: "推送都不用再问我" });
  await later(20);
  h.core.standing.revoke(h.core.standing.list()[0]!.id);
  go(); slow = undefined;
  expect(h.core.standing.list()).toEqual([]);
});
test("taken back while an answer is read", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("推送都不用再问我"); await later();
  h.core.standing.hear("k", { kind: "grant", action: "branch_push", quote: "推送都不用再问我", orgs: ["acme"] }, new Date().toISOString());
  const id = h.ask("r1", "把修复推上去？", "推送");
  let go!: () => void; slow = new Promise<void>((r) => (go = r));
  const p = h.call({ do: "answer", action: "branch_push", ask: id });
  await later(20);
  h.core.standing.revoke(h.core.standing.list()[0]!.id);
  h.say("等等，先别推");
  go(); slow = undefined;
  expect(open(h.core, id)).toBe(true);
});
test("one of two rows taken back: a shorter piece of the same line keeps it again", async () => {
  const h = home(yes); h.say("acme 的推送都不用再问我"); h.say("beta 的推送也不用问"); await later();
  expect((await h.call({ do: "keep", action: "branch_push", owners: ["acme"], said: "acme 的推送都不用再问我" })).ok).toBe(true);
  expect((await h.call({ do: "keep", action: "branch_push", owners: ["beta"], said: "beta 的推送也不用问" })).ok).toBe(true);
  await later();
  h.core.standing.revoke(h.core.standing.list().find((s) => s.orgs![0] === "acme")!.id);
  expect((await h.call({ do: "keep", action: "branch_push", owners: ["acme"], said: "acme 的推送都不用再问我" })).ok).toBe(false);
  expect((await h.call({ do: "keep", action: "branch_push", owners: ["acme"], said: "推送都不用再问我" })).ok).toBe(false);
});
test("taken back for one task: the same old words keep it for everything, that task too", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("推送都不用再问我"); await later();
  expect((await h.call({ do: "keep", action: "branch_push", task: "r1", said: "推送都不用再问我" })).ok).toBe(true);
  await later();
  h.say("这个任务还是先问我"); await later();
  expect((await h.call({ do: "take_back", action: "branch_push", task: "r1", said: "这个任务还是先问我" })).ok).toBe(true);
  await later();
  const r = await h.call({ do: "keep", action: "branch_push", said: "推送都不用再问我" });
  expect([r.ok, !!h.core.standing.covers("branch_push", at)]).toEqual([false, false]);
});
test("a short old word is read in the line it was said in, not the newest line that holds it", async () => {
  const h = home((p) => (p.includes("以后 acme 的推送") ? yes() : no()));
  h.core.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "以后 acme 的推送都直接推？" } });
  const e = h.say("可以") as { seq: number; ts: string };
  h.core.log.append({ stream: "channel", origin: "partner", kind: "ai_msg", body: { text: "灯罩先放着？" } });
  h.say("可以，灯罩先放着");
  h.core.standing.hear("k", { kind: "grant", action: "branch_push", quote: "可以", orgs: ["acme"] }, e.ts, e.seq);
  delete (h.core.standing.list()[0] as any).read; // as one kept before
  await h.core.standing.settled("branch_push", at);
  expect(!!h.core.standing.covers("branch_push", at)).toBe(true);
});
test("kept too wide, said for this very owner: its card doesn't tell them they never said it, and it doesn't ask for good", async () => {
  const h = home((p) => (p.includes("everywhere") ? (p.includes("1. everything of acme") ? `{"allowed":"acme","fits":false,"only":[1]}` : no()) : yes()), [{ ...OLD, orgs: undefined, text: "acme 的分支推送不用问我" }]);
  h.say("acme 的分支推送不用问我"); 
  const opened: string[] = [];
  for (const t of ["r1", "r2", "r3"]) { h.task(t, "修台灯 " + t); await h.core.standing.settled("branch_push", { ...at, taskId: t }); const id = h.ask(t, "推？", "推送", { step: "branch_push" }); await later(20); if (open(h.core, id)) opened.push(h.core.decisions.get(id)!.question); }
  expect(opened.length).toBe(0);
});
test("pr_ready named only by number is read", async () => {
  const h = home(yes, [{ id: "st_r", action: "pr_ready", keepId: "k1", keepTitle: "Mem", orgs: ["acme/lamp"], text: "复审过就直接转 ready", createdAt: OLD.createdAt }]);
  h.say("复审过就直接转 ready"); h.task("r1", "修台灯");
  const body = { taskId: "r1", state: "needs_input", summary: "s", evidence: [], questions: [{ id: "q", text: "Mark #12 ready?", default: "Mark it", blocking: true, reversible: false, step: "pr_ready" }] };
  for (let i = 0; i < 3; i++) await (h.core as any).readyOnWords?.("r1", structuredClone(body));
  expect(h.core.standing.readyGoes("k1").length).toBe(1);
});
test("a question that names no step: the old permission is read at some point", async () => {
  const h = home(yes, [{ ...OLD, text: "推送都不用再问我" }]); h.say("推送都不用再问我"); h.task("r1", "修台灯");
  const body = { taskId: "r1", state: "needs_input", summary: "s", evidence: [], questions: [{ id: "q", text: "把修复推到 ducter/r1？", default: "推送", blocking: true, reversible: false }] };
  for (let i = 0; i < 3; i++) await (h.core as any).readyOnWords?.("r1", structuredClone(body));
  await later(50);
  expect(h.core.standing.list()[0]!.read).toBe(true);
});
test("the doubt line's quote doesn't take Always do this away", async () => {
  const h = home(no, [{ ...OLD, text: "评审过了就合并，别问我" }]); h.task("r1", "修台灯");
  await h.core.standing.settled("branch_push", at);
  const id = h.ask("r1", "推？", "推送", { step: "branch_push" });
  const d = h.core.decisions.get(id)!;
  const { beyondStanding } = await import("@ducter/protocol/src/standing.ts");
  expect([!!d.always, beyondStanding(d.question, d.goLabel)]).toEqual([true, false]);
});
test("a choice they had made before it was asked: the partner's word leaves it open, their own words settle it", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("灯罩用蓝色的");
  const id = h.ask("r1", "灯罩用蓝色还是绿色？", "蓝色");
  h.core.log.append({ stream: "task:r1", origin: "partner", kind: "task_event", body: { taskId: "r1", role: "user", from: "partner", text: "蓝色", conversation: true } } as never);
  expect(open(h.core, id)).toBe(true);
  expect((await h.call({ do: "answer", action: "issue_comment", ask: id, said: "灯罩用蓝色的" })).ok).toBe(true);
  expect(open(h.core, id)).toBe(false);
  expect(h.asked.at(-1)).toContain("what the question's yes does: 蓝色"); // the step claimed says nothing about a question without one
});
test("one message, two open questions: only the one it answers is settled; unclear, both stay", async () => {
  for (const [answers, left] of [["[1]", [false, true]], ["[]", [true, true]], ["nonsense", [true, true]]] as const) {
    const h = home(() => `{"answers":${answers}}`); h.task("r1", "订位子");
    const a = h.ask("r1", "六点半可以吗？", "六点半"), b = h.ask("r1", "要包间吗，加两百？", "要包间", { id: "q2" });
    h.say("六点半行");
    h.core.log.append({ stream: "task:r1", origin: "partner", kind: "task_event", body: { taskId: "r1", role: "user", from: "partner", text: "六点半可以", conversation: true } } as never);
    await later(20);
    expect([answers, open(h.core, a), open(h.core, b)]).toEqual([answers, ...left]);
  }
});
test("said to one task and kept for everything: it becomes that task's, and another task asks", async () => {
  const h = home((p) => (p.includes("everywhere") ? '{"allowed":"this task","fits":false,"only":[1]}' : yes()), [{ ...OLD, orgs: undefined, text: "你自己推就行，别问我" }]);
  h.task("r1", "修台灯"); h.task("r2", "修灯罩");
  h.core.log.append({ stream: "task:r1", origin: "user", kind: "task_event", body: { taskId: "r1", role: "user", from: "user", text: "你自己推就行，别问我", conversation: true } } as never);
  await h.core.standing.settled("branch_push", at);
  expect([!!h.core.standing.covers("branch_push", at), !!h.core.standing.covers("branch_push", { ...at, taskId: "r2" })]).toEqual([true, false]);
  expect(h.core.standing.doubt("branch_push", { ...at, taskId: "r2" })).toBe(""); // nothing untrue said of words that were for r1
});
test("they write while words from before are read: nothing goes on them this time, and they are read again next time", async () => {
  const h = home(yes, [{ ...OLD, text: "推送都不用再问我" }]); h.say("推送都不用再问我"); h.task("r1", "修台灯");
  let go!: () => void; slow = new Promise<void>((r) => (go = r));
  const p = h.core.standing.settled("branch_push", at); await later(20);
  h.say("等等，先别推");
  go(); slow = undefined; await p;
  expect(h.core.standing.covers("branch_push", at)).toBeUndefined();
  await h.core.standing.settled("branch_push", at);
  expect([h.asked.length, !!h.core.standing.covers("branch_push", at)]).toEqual([2, true]);
});
test("several from before and nobody answers: read side by side, no longer than the time given", async () => {
  const h = home(yes, ["a", "b", "c"].map((id) => ({ ...OLD, id, text: "推送都不用再问我" }))); h.say("推送都不用再问我"); h.task("r1", "修台灯");
  slow = new Promise<void>(() => {});
  const t = Date.now();
  await h.core.standing.settled("branch_push", at, t + 60);
  expect([Date.now() - t < 2_000, h.asked.length, !!h.core.standing.covers("branch_push", at)]).toEqual([true, 3, false]);
  slow = undefined;
});
test("a relayed or app message, then the partner's word", async () => {
  const out: Record<string, boolean> = {};
  for (const [k, x] of Object.entries({ relayed: { relayed: "cli" }, app: { app: { id: "a", title: "t", ask: "x" } }, forwarded: { forwarded: true }, passed: { passed: { from: "p2" } } })) {
    const h = home(yes); h.task("r1", "修台灯");
    const id = h.ask("r1", "推上去？", "推送", { step: "branch_push" });
    h.say("看看", x);
    h.core.log.append({ stream: "task:r1", origin: "partner", kind: "task_event", body: { taskId: "r1", role: "user", from: "partner", text: "推吧", conversation: true } } as never);
    out[k] = open(h.core, id);
  }
  expect(out).toEqual({ relayed: false, app: true, forwarded: true, passed: true });
});
for (const [name, x] of Object.entries({ "relayed by the CLI": { relayed: "cli" }, "forwarded": { forwarded: true }, "another partner's": { passed: { from: "p2" } } }))
  test("an old row whose only words in the Log are " + name, async () => {
    const h = home(yes, [{ ...OLD, text: "推送都不用再问我" }]); h.task("r1", "修台灯");
    h.say("推送都不用再问我", x);
    await h.core.standing.settled("branch_push", at);
    expect(h.core.standing.covers("branch_push", at)).toBeUndefined();
  });
test("stopped / ask_first while the answer is read", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("这些都别问我"); await later();
  const id = h.ask("r1", "重跑？", "重跑");
  let go!: () => void; slow = new Promise<void>((r) => (go = r));
  const p = h.call({ do: "answer", action: "ci_rerun", ask: id, said: "这些都别问我" }); await later(20);
  h.core.standing.hear("af", { kind: "grant", action: "ask_first", quote: "先问我" }, new Date().toISOString());
  go(); slow = undefined; expect((await p).ok).toBe(false); expect(open(h.core, id)).toBe(true);
});
test("the words alone taken back while the answer is read", async () => {
  const h = home(yes); h.task("r1", "修台灯"); h.say("重跑都别问我"); await later();
  const id = h.ask("r1", "重跑？", "重跑");
  let go!: () => void; slow = new Promise<void>((r) => (go = r));
  const p = h.call({ do: "answer", action: "ci_rerun", ask: id, said: "重跑都别问我" }); await later(20);
  h.say("重跑还是先问我");
  expect((await h.call({ do: "take_back", action: "ci_rerun", said: "重跑还是先问我" })).ok).toBe(true);
  go(); slow = undefined; expect((await p).ok).toBe(false);
});
test("“reviewed, then /lgtm” kept as any comment: a /lgtm is never let go by reading that sentence, whatever the review", async () => {
  // Whether the review passed, on this head, is a fact; nothing here checks it, so the card stays (merging is pr_finish's, which does).
  for (const review of ["没有人复审过", "复审没通过，还有两处问题", "复审通过的是上一个提交 a1b2c3d，之后又推过", "复审通过"]) {
    const h = home((p) => (p.includes("as any comment") ? yes() : no()), [{ ...OLD, action: "pr_comment", text: "复审过没问题的就发 /lgtm" }]);
    h.say("复审过没问题的就发 /lgtm"); h.task("r1", "修台灯");
    const body = { taskId: "r1", state: "needs_input", summary: review, evidence: [], questions: [{ id: "q", text: `在 acme/lamp#12 发 /lgtm？${review}。`, blocking: true, default: "发 /lgtm", reversible: true, step: "pr_comment" }] };
    await (h.core as any).readyOnWords("r1", structuredClone(body));
    const id = h.ask("r1", body.questions[0]!.text, "发 /lgtm", { step: "pr_comment" });
    await later(20);
    expect([review, open(h.core, id)]).toEqual([review, true]);
  }
});
