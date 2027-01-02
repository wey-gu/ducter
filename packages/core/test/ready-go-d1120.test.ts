// D1120: the person's words let one Auto's reviewed PRs leave draft without a card. Every edge asks them as before.
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, HandoffBody, Runner } from "@ducter/protocol";
import type { CoreApi } from "@ducter/protocol/src/internal.ts";
import { registerTaskTools } from "@ducter/runner/src/tools.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";
import { createGoals } from "../src/goals.ts";
import { createTheirWord } from "../src/their-word.ts";
import { createReadyGo, type PrNow } from "../src/ready-go.ts";
import { openLog } from "../src/log.ts";
import { openStanding } from "../src/standing.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir, tick } from "./helpers.ts";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const HEAD = "6e40aaca4c0000000000000000000000000000aa";
const PR = "o/mem#15528";

function boot(over: { reader?: (p: string) => Promise<{ text: string }>; others?: Record<string, PrNow>; now?: Partial<PrNow>; passed?: boolean | "fails"; from?: string[]; repos?: string[]; handed?: Partial<HandoffBody>[]; mark?: (head: string) => { ok: boolean; message: string; ref?: string } } = {}) {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "d.db"), persona: "default" });
  cleanups.push(t.cleanup, () => log.close());
  const standing = openStanding({ dataDir: t.dir });
  if (over.repos?.length !== 0) standing.keepReady({ keepId: "kp_a", keepTitle: "维护", repos: over.repos ?? ["o/mem"], quote: "复审通过就转为 Ready", at: "2026-12-24T01:00:00Z" });
  const marked: string[] = [];
  const read: string[][] = [];
  const handoffs = (over.handed ?? [{}]).map((h) => ({ handoffId: "h", key: "k", from: { task: "round1" }, to: { helper: "b" }, item: { kind: "pr", ref: PR }, said: "", state: "taken", givenAt: "", at: "", taskId: "rev", ...h })) as unknown as HandoffBody[];
  const goals = createGoals({ log, handoffs: () => [], auto: () => undefined, autoOfRoutine: () => undefined, repoOf: () => "o/mem" });
  const go = createReadyGo({
    log,
    theirWord: createTheirWord({ log, goals, handoffs: () => handoffs, owned: () => [PR], repoOf: () => "o/mem", standing: () => [], ask: () => over.reader }),
    goFor: (k, repo) => standing.readyGoes(k).find((s) => s.orgs!.includes(repo.toLowerCase())),
    goesOf: (k) => standing.readyGoes(k),
    autoOf: (id) => (id.startsWith("round") ? "kp_a" : undefined),
    handoffs: () => handoffs,
    owned: (id) => (id.startsWith("round") ? [PR] : []),
    from: () => over.from ?? ["agent"],
    read: async (pr) => (over.others && pr !== PR ? over.others[pr] : { open: true, draft: true, head: HEAD, labels: ["do-not-merge/work-in-progress"], ...over.now }),
    mark: async (_id, pr, head) => (marked.push(pr), over.mark?.(head) ?? { ok: true, message: `Marked ${pr} ready for review.`, ref: "https://github.com/o/mem/pull/15528" }),
    judge: () => async (w) => {
      read.push(w.reviews);
      if (over.passed === "fails") throw new Error("no answer");
      return over.passed ?? true;
    },
  });
  const say = (taskId: string, summary: string) => log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "progress", summary, evidence: [], questions: [] } });
  const ask = async (taskId: string, summary: string, q = "#15528 转 Ready？", step: string | undefined = "pr_ready") =>
    (await go.take(taskId, { taskId, state: "needs_input", summary, evidence: [], questions: [{ id: "q", text: q, blocking: true, reversible: true, ...(step ? { step } : {}) }] } as unknown as Bodies["report"]))?.said;
  return { go, marked, read, say, ask, log, standing, dir: t.dir };
}
const OK = "独立复验 6e40aaca4c 通过，没有遗留问题。";

test("the task the Auto handed the PR to reviewed its present commit: marked ready, no card", async () => {
  const b = boot();
  expect(await b.ask("rev", OK)).toContain("Done, on the user's standing words");
  expect(b.marked).toEqual([PR]);
  const line = b.log.read({ kinds: ["job_status"], limit: 5 })[0]!.body as Bodies["job_status"];
  expect(line.ref).toBe("https://github.com/o/mem/pull/15528");
  expect(b.go.line("kp_a")).toContain("o/mem");
  expect(b.go.line("kp_other")).toBeUndefined();
});

test("the round that wrote it asks: only the other task's own words count, never the writer's", async () => {
  const b = boot();
  expect(await b.ask("round1", OK)).toContain("found no such review");
  expect(b.marked).toEqual([]);
  b.say("rev", OK);
  expect(await b.ask("round1", "转 Ready 吧。")).toContain("Done");
  expect(b.read.at(-1)!.join()).toContain("独立复验");
  expect(b.read.at(-1)!.join()).not.toContain("转 Ready 吧");
  // Nobody was given it to review: the writer can't stand in.
  const c = boot({ handed: [] });
  expect(await c.ask("round1", OK)).toContain("found no such review");
  expect(c.marked).toEqual([]);
});

test("a review of an older commit, or one that didn't pass, goes back once; asked again, it is the person's card", async () => {
  const b = boot();
  expect(await b.ask("rev", "独立复验 1111111 通过。")).toContain(HEAD.slice(0, 10));
  expect(await b.ask("rev", "独立复验 1111111 通过。")).toBeUndefined();
  const c = boot({ passed: false });
  expect(await c.ask("rev", OK)).toContain("Not sent to the user");
  expect(await c.ask("rev", OK)).toBeUndefined();
  expect([...b.marked, ...c.marked]).toEqual([]);
});

test("everything outside their words asks as before", async () => {
  const cases: [string, ReturnType<typeof boot>, Parameters<ReturnType<typeof boot>["ask"]>][] = [
    ["nothing kept", boot({ repos: [] }), ["rev", OK]],
    ["another repository", boot({ repos: ["o/other"] }), ["rev", OK]],
    ["handed over by a task that is no round of an Auto", boot({ handed: [{ from: { task: "mine" } }] }), ["rev", OK]],
    ["handed to another task", boot({ handed: [{ taskId: "else" }] }), ["rev", OK]],
    ["another PR than the one handed", boot(), ["rev", OK, "#15523 转 Ready？"]],
    ["two PRs in one question", boot(), ["rev", OK, "#15528 和 #15523 转 Ready？"]],
    ["another step", boot(), ["rev", OK, "#15528 合并？", ""]],
    ["a web page is behind it", boot({ from: ["agent", "web"] }), ["rev", OK]],
    ["on hold", boot({ now: { labels: ["do-not-merge/hold"] } }), ["rev", OK]],
    ["closed", boot({ now: { open: false } }), ["rev", OK]],
    ["no answer from the model", boot({ passed: "fails" }), ["rev", OK]],
  ];
  for (const [why, b, a] of cases) {
    expect([why, await b.ask(...a)]).toEqual([why, undefined]);
    expect([why, b.marked]).toEqual([why, []]);
  }
  const moved = boot({ mark: () => ({ ok: false, message: "newer commit" }) });
  expect(await moved.ask("rev", OK)).toBeUndefined();
  expect(moved.log.read({ kinds: ["job_status"], limit: 5 })).toHaveLength(0);
});

test("D1282: what another AI's look left open, or a rule that stopped the run, asks at this door too", async () => {
  const q = { id: "q", text: "#15528 转 Ready？", blocking: true, reversible: true, step: "pr_ready" };
  const take = async (more: object) => {
    const b = boot();
    await b.go.take("rev", { taskId: "rev", state: "needs_input", summary: OK, evidence: [], questions: [q], ...more } as never);
    return b.marked.length;
  };
  expect(await take({ look: { by: "codex", found: ["x"], left: ["the migration drops a column"] } })).toBe(0);
  expect(await take({ stop: { gate: "review", why: "no independent review" } })).toBe(0);
  expect(await take({ look: { by: "codex", found: ["x"], left: [] } })).toBe(1);
});

test("D1282: words typed to the reviewing task, or to the round that handed it over, hold it back; a Not now on it does too", async () => {
  const reader = async (p: string) => wordsAlone(p, true, "先别转 Ready") ?? { text: "{}" };
  const type = (b: ReturnType<typeof boot>, id: string, text: string) => b.log.append({ stream: `task:${id}`, origin: "user", kind: "task_event", body: { taskId: id, role: "user", from: "user", text } } as never);
  for (const [id, text, r, goes] of [["rev", "这个先别转 Ready，我看完再说", reader, false], ["round1", "这个先别转 Ready，我看完再说", reader, false], ["rev", "这个先别转 Ready，我看完再说", undefined, false], ["rev", "标题改短一点", reader, true]] as const) {
    const b = boot(r && { reader: r });
    type(b, id, text);
    await b.ask("rev", OK);
    expect([id, text, !!r, b.marked.length]).toEqual([id, text, !!r, goes ? 1 : 0]);
  }
  const b = boot();
  b.log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d1", taskId: "rev", question: "#15528 转 Ready？", goLabel: "转", defaultOption: "hold", reversible: true } } as never);
  await b.ask("rev", OK);
  expect(b.marked).toEqual([]);
  b.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: "d1", option: "hold", by: "user" } } as never);
  await b.ask("rev", OK);
  expect(b.marked).toEqual([]);
});

test("kept only for one Auto and whole repositories; the general lookups never match it; taken back by id", () => {
  const { standing, dir } = boot();
  expect(standing.covers("pr_ready", { taskId: "x", owner: "o", repo: "o/mem" })).toBeUndefined();
  expect(standing.allows("pr_ready", PR)).toBeUndefined();
  expect(standing.keepReady({ keepId: "kp_a", keepTitle: "", repos: ["o"], quote: "x", at: "" })).toBeUndefined();
  expect(standing.keepReady({ keepId: "kp_b", keepTitle: "", repos: [], quote: "x", at: "" })).toBeUndefined();
  const f = join(dir, "standing.json");
  expect(existsSync(f)).toBe(true);
  // A file that says more than was ever kept is not believed.
  const j = JSON.parse(readFileSync(f, "utf8"));
  j.items.push({ id: "st_x", action: "pr_ready", text: "x", createdAt: "" });
  writeFileSync(f, JSON.stringify(j));
  const again = openStanding({ dataDir: dir });
  expect(again.list().map((s) => s.keepId)).toEqual(["kp_a"]);
  expect(again.revoke(again.list()[0]!.id)).toBe(true);
  expect(again.readyGoes("kp_a")).toEqual([]);
});

const gone: PrNow = { open: false, draft: false, head: HEAD, labels: [] };
test("a question that names merged PRs or an issue in passing is still about its one draft (#15499, 2026-12-24)", async () => {
  const b = boot({ others: { "o/mem#15498": gone, "o/mem#15504": gone } });
  const said = await b.ask("rev", OK, "此前授权覆盖 #15498 和 #15504。是否在 #15528（修 #13985）补发测试证据，复核后转 Ready？");
  expect(said).toContain("Done, on the user's standing words");
  expect(said).toContain("neither done nor sent");
  expect(b.marked).toEqual([PR]);
  // Another draft named beside it, covered or not: which is meant is the person's to see.
  const c = boot({ others: { "o/mem#15523": { ...gone, open: true, draft: true } } });
  expect(await c.ask("rev", OK, "#15528 和 #15523 转 Ready？")).toBeUndefined();
  expect(c.marked).toEqual([]);
});

test("a report with another question beside it: the PR is marked, the other question still goes to the person", async () => {
  const b = boot();
  const other = { id: "g", text: "网关要不要兼容？", blocking: false, reversible: true };
  const r = await b.go.take("rev", { taskId: "rev", state: "needs_input", summary: OK, evidence: [], questions: [{ id: "q", text: "#15528 转 Ready？", blocking: true, reversible: true, step: "pr_ready" }, other] } as unknown as Bodies["report"]);
  expect(b.marked).toEqual([PR]);
  expect(r!.left).toEqual([other] as never);
});

test("one hand-off that names several PRs covers each it names with its repository (#15217, 2026-12-24)", async () => {
  const n = "o/mem#15217";
  const said = "o/mem#15528 对应 #15170。mem#15217 对应 #14927，community#1294 待 Windows。";
  const draft: PrNow = { open: true, draft: true, head: HEAD, labels: [] };
  const ok = `#15217 独立复验 ${HEAD.slice(0, 10)} 通过，没有遗留问题。`;
  const ask = (handed: Partial<HandoffBody>[], task = "rev") => {
    const b = boot({ handed, others: { [n]: draft, "o/mem#14927": gone, "o/mem#1294": draft } });
    return b.ask(task, ok, "将 o/mem #15217 转为正式 PR？").then((r) => [r?.slice(0, 4), b.marked]);
  };
  expect(await ask([{ said }])).toEqual(["Done", [n]]);
  expect(await ask([{ said: "", adds: [{ at: "", text: "还有 https://github.com/o/mem/pull/15217" }] }])).toEqual(["Done", [n]]);
  // Not named, only a bare number, another repository's, a longer number, or handed by no round: a card.
  for (const h of [{ said: "" }, { said: "#15217" }, { said: "x/mem#15217 my-mem#15217 community#15217" }, { said: "mem#152170" }, { said, from: { task: "mine" } as never }, { said, taskId: "else" }]) expect([h.said, await ask([h])]).toEqual([h.said, [undefined, []]]);
  const c = boot({ handed: [{ said }], others: { "o/mem#1294": draft } });
  expect(await c.ask("rev", "#1294 独立复验 6e40aaca4c 通过", "#1294 转 Ready？")).toBeUndefined();
  expect(c.marked).toEqual([]);
});

// The whole way, as a task meets it: a real home, the Auto's round, its hand-off, the tool the reviewer calls.
test("through a real home: the reviewer's report_to_main marks the PR ready, and no card is made; without their words it is a card", async () => {
  for (const kept of [true, false]) {
    const t = tempDir();
    const clock = new FakeClock(Date.parse("2026-12-24T01:00:00Z"));
    const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, clock, keeps: { endAsk: async () => ({ none: true }) }, readyJudge: async () => true });
    registerTaskTools(core as unknown as CoreApi);
    core.setPartner({ onTrigger: () => {} });
    const marked: string[] = [];
    const briefs: string[] = [];
    const open = (taskId: string, title: string, untrusted?: boolean) => {
      core.log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title, project: "", place: { kind: "none" }, harness: "codex", brief: "x", ...(untrusted ? { untrusted: { from: ["agent"] } } : {}) } });
      core.tasks.setState(taskId, "working", "hot");
      return core.tasks.get(taskId)!;
    };
    core.setRunner({
      harness: { start: async () => ({}), available: async () => [] },
      openTask: async (i: { title: string; brief: string }) => (briefs.push(i.brief), open("rt1", i.title)),
      send: async () => ({ delivered: "prompted" as const }),
      interrupt: async () => {},
      drop: async () => {},
      readPr: async () => ({ open: true, draft: true, head: HEAD, labels: [] }),
      markReady: async (_id: string, pr: string, head?: string) => (marked.push(`${pr} ${head}`), { ok: true, message: `Marked ${pr} ready for review.`, ref: "https://github.com/o/mem/pull/15528" }),
    } as unknown as Runner);
    try {
      const made = await core.keeps.make({ title: "维护", said: "修完分给我的 bug", brief: "修 bug", wake: { at: { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "Asia/Shanghai" } }, whenWords: "每小时", lookNow: false });
      if (!made.ok) throw new Error(made.error);
      if (kept) core.standing.keepReady!({ keepId: made.keep.keepId, keepTitle: "维护", repos: ["o/mem"], quote: "复审通过就转为 Ready", at: "" });
      for (let i = 0; i < 40 && !briefs.length; i++) {
        clock.advance(5 * 60_000);
        await tick();
      }
      expect(briefs).toHaveLength(1);
      expect(briefs[0]!.includes("leave draft without asking")).toBe(kept);
      const h = core.helpers.make({ name: "PR Babysitter", about: "PRs", brief: "Own each PR." });
      if (!h.ok) throw new Error(h.error);
      core.keeps.sync();
      const g = core.handoffs.giveLocal({ helper: h.helper, text: "请独立复审 https://github.com/o/mem/pull/15528", fromTask: "rt1", fromName: "Ducter" });
      open("rev", "独立复审 #15528", true);
      core.handoffs.claim(g.handoff.messages![0]!, "rev");
      const said = await core.mcp.call({ role: "task", taskId: "rev" }, "report_to_main", { state: "needs_input", summary: OK, evidence: [], questions: [{ text: "把 #15528 转为 Ready？", blocking: true, default: "转 Ready", reversible: true, step: "pr_ready" }] });
      for (let i = 0; i < 10; i++) await tick();
      const cards = core.log.read({ kinds: ["decision"], limit: 20 }).filter((e) => (e.body as Bodies["decision"]).taskId === "rev");
      expect(marked).toEqual(kept ? [`${PR} ${HEAD}`] : []);
      expect(cards).toHaveLength(kept ? 0 : 1);
      if (kept) expect(String(said)).toContain("No card was made");
    } finally {
      await core.stop();
      t.cleanup();
    }
  }
});
