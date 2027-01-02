// D596: 开发做完、验证好，直接开 PR 交给帮手 / Verified work goes straight to a PR and your helper. The
// author said once (the Mac, 2026-11-26): 「以后我让你做开发的工作，请都按照这个标准（不一定分配给谁），做好了
// PR，研究实现设计验证好之后，交给 PR baby sitter 哈。」 The partner keeps it as a pr_open go (here: as its
// without_asking tool calls the store); a task whose work is verified calls open_pr and Ducter pushes
// its branch and opens its PR with no card, in Done for you with their words, one line the first
// time; an unverified one opens nothing; nothing ever merges; taken back, open_pr is gone again.
// Fakes only: a stub runner (no git, no GitHub), no model.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STANDING_ACTIONS, type Bodies, type Runner, type TaskCard } from "@ducter/protocol";
import { startCore, type CoreOptions } from "../src/core.ts";
import { createDid } from "../src/did.ts";
import { prFirstLine } from "../src/standing.ts";
import { taskBrief } from "../../runner/src/brief.ts";
import { wordsAlone } from "./ask-words.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const WORDS = "以后我让你做开发的工作，请都按照这个标准（不一定分配给谁），做好了 PR，研究实现设计验证好之后，交给 PR baby sitter 哈。";
const PR = "https://github.com/nowledge-co/mem/pull/11391";
const TASK = "m11390";

function boot(opts: Partial<CoreOptions> = {}, row?: object) {
  const t = tempDir();
  if (row) mkdirSync(join(t.dir, "data")), writeFileSync(join(t.dir, "data/standing.json"), JSON.stringify({ items: [row], heard: {}, split: true }));
  const core = startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 5, ...opts });
  stops.push(t.cleanup, () => core.stop());
  core.setPartner({ onTrigger: () => {} });
  core.settings.set({ language: "zh" });
  const opened: { taskId: string; pr?: { title?: string; body?: string; ready?: boolean } }[] = [];
  const merged: string[] = [];
  core.setRunner({
    harness: { start: async () => Promise.reject(new Error("no model")), available: async () => [] },
    openTask: async (): Promise<TaskCard> => Promise.reject(new Error("no")),
    send: async () => ({ delivered: "prompted" as const }),
    interrupt: async () => {},
    drop: async () => {},
    openPr: async (taskId: string, pr?: { title?: string; body?: string; ready?: boolean }) => (opened.push({ taskId, ...(pr ? { pr } : {}) }), { ok: true, message: "Opened a PR for ducter/fix-11390.", ref: PR }),
    merge: async (taskId: string) => (merged.push(taskId), { ok: true, message: "merged" }),
  } as unknown as Runner);
  // The Mac's task in shape: a repo task cloned from nowledge-co/mem, its fix committed on its branch.
  core.log.append({ stream: `task:${TASK}`, origin: "partner", kind: "task_open", body: { taskId: TASK, title: "修 Mem #11390", project: "", place: { kind: "repo", device: "local", repoPath: "/r/mem", clone: "nowledge-co/mem", branch: "ducter/fix-11390", baseBranch: "main" }, harness: "codex", brief: "修 #11390" } });
  core.tasks.setState(TASK, "working", "hot");
  const call = (args: unknown) => core.mcp.call({ role: "task", taskId: TASK } as never, "open_pr", args) as Promise<{ ok: boolean; pr?: string; note?: string; error?: string }>;
  const listed = () => core.mcp.listed({ role: "task", taskId: TASK } as never);
  // research/247 Brief A: the first-use fact joins the task's card, never the partner's voice.
  const said = () => core.log.read({ stream: `task:${TASK}`, kinds: ["subject_info"], limit: 50 }).map((e) => (e.body as Bodies["subject_info"]).text);
  return { core, opened, merged, call, listed, said };
}

const grant = (core: ReturnType<typeof startCore>) => core.standing.hear("tool:dev", { kind: "grant", action: "pr_open", quote: WORDS }, new Date().toISOString())!.kept!;

test("the saying kept: bounded where the person's tasks work, listed once, covering the push, in the brief", () => {
  const { core, listed } = boot();
  expect(listed()).not.toContain("open_pr"); // nothing said yet: no such tool, the task asks as before
  const kept = grant(core);
  expect(kept).toMatchObject({ action: "pr_open", text: WORDS, orgs: ["nowledge-co"] });
  expect(core.standing.covers("branch_push", { taskId: TASK, owner: "nowledge-co" })?.id).toBe(kept.id);
  expect(core.standing.covers("pr_open", { taskId: "other", owner: "someone-else" })).toBeUndefined(); // another owner asks
  expect(core.goesFor!(TASK).map((s) => s.action)).toEqual(["pr_open"]);
  expect(listed()).toContain("open_pr");
  const brief = taskBrief({ partnerName: "Ducter", taskId: TASK, title: "t", brief: "b", place: { kind: "none" }, cwd: "/w", mcpServerName: "ducter", goes: core.goesFor!(TASK).map((s) => ({ action: s.action, words: s.text })) });
  expect(brief).toContain("## What you may do without asking");
  expect(brief).toContain("call `open_pr`");
  expect(brief).toContain("Never merge");
});

test("verified: Ducter pushes and opens the PR with no card, in Done for you with their words, one line the first time", async () => {
  const { core, opened, merged, call, said } = boot();
  const kept = grant(core);
  const r = await call({ title: "fix: 搜索结果分页 (#11390)", body: "修复 #11390。", checks: ["bun test packages/search: 42 passed", "Playwright e2e on the search page: passed"], hand_to: "PR Babysitter" });
  expect(r).toMatchObject({ ok: true, pr: PR });
  expect(r.note).toContain("hand it to PR Babysitter");
  expect(r.note).toContain("Never merge");
  expect(opened).toEqual([{ taskId: TASK, pr: { title: "fix: 搜索结果分页 (#11390)", body: "修复 #11390。", ready: true } }]);
  expect(core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 })).toHaveLength(0);
  const job = core.log.read({ stream: "channel", kinds: ["job_status"], limit: 50 }).map((e) => e.body as Bodies["job_status"]).at(-1)!;
  expect(job).toMatchObject({ taskId: TASK, act: "open_pr", ref: PR, by: "rule", standing: kept.id, said: WORDS });
  expect(said()).toEqual([prFirstLine("zh", { title: "修 Mem #11390", link: `[#11391](${PR})`, who: "PR Babysitter" }).replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")]);
  expect(said()[0]).toContain("交给了 PR Babysitter，等它接手"); // D598: handed, never 跟进 before it is taken
  const did = createDid({ log: core.log, tasks: core.tasks }).query({});
  expect(did.items.find((x) => x.taskId === TASK)).toMatchObject({ kind: "changed", sub: "pr", link: PR, go: { by: "said", words: WORDS } });
  // One PR a task: a second call opens nothing; the first-time line never comes again.
  const again = await call({ title: "x", checks: ["y"] });
  expect(again.ok).toBe(false);
  expect(again.error).toContain("already has its PR");
  expect(opened).toHaveLength(1);
  expect(said()).toHaveLength(1);
  expect(merged).toEqual([]); // never a merge
});

test("D598: with the person's helper on this home, the PR is handed to it at once and is taken only when a task of its has it", async () => {
  const { core, call } = boot();
  grant(core);
  const made = core.helpers!.make({ name: "Nowledge Mem PR Babysitter", about: "PRs on nowledge-co/mem", brief: "Own each PR to the end; /lgtm on Prow/Tide repos." });
  if (!made.ok) throw new Error("no helper");
  await new Promise((r) => setTimeout(r, 20)); // its Keep is made from helpers.json
  const r = await call({ title: "fix: 搜索结果分页 (#11390)", checks: ["bun test packages/search: 42 passed"], hand_to: "PR Babysitter" });
  expect(r).toMatchObject({ ok: true, pr: PR });
  expect(r.note).toContain("handed, not taken");
  expect(r.note).not.toContain("has taken it");
  const hand = core.log.read({ stream: "channel", kinds: ["bridge_msg"], limit: 50 }).map((e) => e.body as Bodies["bridge_msg"]).find((b) => b.local);
  expect(hand).toMatchObject({ direction: "in", helper: made.helper.id, fromTask: TASK, mine: true, local: true });
  expect(hand!.text).toContain(PR);
  expect(core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 })).toHaveLength(0); // no card
  // The helper's task took it (its claim): the Keep holds it, with its round.
  core.log.append({ stream: "task:bs1", origin: "partner", kind: "task_open", body: { taskId: "bs1", title: "接手 mem#11391", project: "", place: { kind: "none" }, harness: "codex", brief: "x" } });
  core.tasks.setState("bs1", "working", "hot");
  core.log.append({ stream: "channel", origin: "partner", kind: "bridge_msg", body: { direction: "out", messageId: "local-claim", inReplyTo: hand!.messageId, helper: made.helper.id, to: "Ducter", text: "接了", taskId: "bs1", state: "sent" } });
  const k = core.keeps!.all().find((x) => x.from.kind === "helper")!;
  expect(core.keeps!.page(k.keepId)!.items.map((i) => i.taskId)).toEqual(["bs1"]);
  expect(core.keeps!.page(k.keepId)!.rounds.some((x) => x.woke === "arrival" && x.taskId === "bs1")).toBe(true);
});

test("not verified: nothing is pushed or opened, and the task is told to keep working or say what is left", async () => {
  const { core, opened, call } = boot();
  grant(core);
  const r = await call({ title: "fix #11390", checks: [] });
  expect(r.ok).toBe(false);
  expect(r.error).toContain("Not verified yet");
  expect(opened).toEqual([]);
  expect(core.log.read({ stream: "channel", kinds: ["job_status"], limit: 50 })).toHaveLength(0);
});

test("a merge never becomes standing, and the floor stays out", () => {
  expect(STANDING_ACTIONS).not.toContain("merge" as never);
  for (const floor of ["pay", "sign_in", "delete", "merge"]) expect(STANDING_ACTIONS.includes(floor as never)).toBe(false);
  const { core } = boot();
  expect(core.standing.hear("tool:m", { kind: "grant", action: "merge" as never, quote: "直接合并" }, new Date().toISOString())).toBeUndefined();
  expect(core.standing.list()).toEqual([]);
});

test("another AI's look left a point open: open_pr opens nothing and sends it to the person; put right, it goes (D1282)", async () => {
  const { core, opened, call } = boot();
  grant(core);
  const look = (left: string[]) => core.log.append({ stream: `task:${TASK}`, origin: "task", kind: "report", body: { taskId: TASK, state: "blocked", summary: "好了", evidence: [], questions: [], look: { by: "codex", found: ["x"], left } } } as never);
  const args = { title: "fix: 搜索结果分页", checks: ["bun test: 42 passed"] };
  look(["the last page is skipped"]);
  const r = await call(args);
  expect(r.ok).toBe(false);
  expect(r.error).toContain("the last page is skipped");
  expect(opened).toEqual([]);
  look([]);
  expect((await call(args)).ok).toBe(true);
});

test("taken back: open_pr is gone and a call opens nothing (the task asks again)", async () => {
  const { core, opened, call, listed } = boot();
  const kept = grant(core);
  expect(core.standing.revoke(kept.id)).toBe(true);
  expect(listed()).not.toContain("open_pr");
  expect(core.goesFor!(TASK)).toEqual([]);
  const r = await call({ title: "fix", checks: ["bun test: passed"] });
  expect(r.ok).toBe(false);
  expect(opened).toEqual([]);
});

test("the backfill note is given once per home", () => {
  const { core } = boot();
  expect(core.standing.once("d596:pr_open")).toBe(true);
  expect(core.standing.once("d596:pr_open")).toBe(false);
});

// ---------- D1282: their word about this very PR, and what they do while it is looked at ----------

const GO = { title: "fix", checks: ["bun test: ok"] };
const asksPr = (core: ReturnType<typeof startCore>, step?: string, text = "推上去并开 PR？") => {
  core.log.append({ stream: `task:${TASK}`, origin: "task", kind: "report", body: { taskId: TASK, state: "needs_input", summary: "好了", evidence: [], questions: [{ id: "q", text, blocking: true, reversible: false, default: "好", ...(step ? { step } : {}) }] } } as never);
  return (core.log.read({ stream: "channel", kinds: ["decision"], limit: 50 }).at(-1)!.body as Bodies["decision"]).decisionId;
};
const types = (core: ReturnType<typeof startCore>, text: string) => core.log.append({ stream: `task:${TASK}`, origin: "user", kind: "task_event", body: { taskId: TASK, role: "user", from: "user", text, conversation: true } } as never);
/** Reads each later line of theirs: one that says 看一眼 holds, any other doesn't. */
const sinceReader = async (p: string) => wordsAlone(p, true, "看一眼") ?? { text: "{}" };

const readAs = (core: ReturnType<typeof startCore>, id: string, acts: string[], would = "ask") => core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id, taskId: TASK, question: "推上去？", would, why: "handed", acts, ms: 1 } } as never);
const cardOf = (core: ReturnType<typeof startCore>, id: string, question: string, askRead?: string) => core.log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId: id, taskId: TASK, question, goLabel: "好", defaultOption: "hold", reversible: false, ...(askRead ? { askRead } : {}) } } as never);

test("what lets a part of the step go settles nothing they held about the rest of it: open_pr opens nothing", async () => {
  const held: Record<string, (c: ReturnType<typeof startCore>) => void> = {
    "typed, then a mere push that went": (c) => (types(c, "分支可以推，开 PR 之前先给我看一眼"), readAs(c, "a1", ["push_own_branch"], "go")),
    "Not now, then Go on a mere push": (c) => (readAs(c, "a1", ["push_own_branch", "open_pr"]), cardOf(c, "d1", "开 PR？", "a1"), c.decisions.decide("d1", "hold"), readAs(c, "a2", ["push_own_branch"]), cardOf(c, "d2", "推到分支？", "a2"), c.decisions.decide("d2", "go")),
    "Not now, then Go on a question nobody read": (c) => (cardOf(c, "d1", "推上去并开 PR？"), c.decisions.decide("d1", "hold"), cardOf(c, "d2", "灯罩用蓝色？"), c.decisions.decide("d2", "go")),
  };
  for (const [name, does] of Object.entries(held)) {
    const { core, opened, call } = boot({ askRead: sinceReader });
    grant(core);
    await Bun.sleep(5);
    does(core);
    await Bun.sleep(5);
    expect([name, (await call(GO)).ok, opened.length]).toEqual([name, false, 0]);
  }
});

test("an answer that can't be read isn't kept: the next look reads anew", async () => {
  let sane = false;
  const { core, opened, call } = boot({ askRead: async (p: string) => (sane ? sinceReader(p) : { text: "sorry, one moment" }) });
  grant(core);
  await Bun.sleep(5);
  types(core, "颜色用蓝的");
  await Bun.sleep(5);
  expect((await call(GO)).ok).toBe(false);
  sane = true;
  expect([(await call(GO)).ok, opened.length]).toEqual([true, 1]);
});

test("after a restart a message answers only what it could when it came, and is read once: news of the partner's from before they said anything closes nothing", async () => {
  for (const before of [true, false]) {
    const t = tempDir();
    stops.push(t.cleanup);
    let asked = 0;
    const up = (read: () => Promise<{ text: string }>) => startCore({ dataDir: join(t.dir, "data"), port: 0, push: false, batchMs: 1, earnedAsk: async () => (asked++, read()) } as never);
    const a = up(async () => Promise.reject(new Error("down")));
    a.log.append({ stream: "task:r1", origin: "system", kind: "task_open", body: { taskId: "r1", title: "订位子", project: "", place: { kind: "none" }, harness: "codex", brief: "b" } } as never);
    a.log.append({ stream: "task:r1", origin: "task", kind: "report", body: { taskId: "r1", state: "needs_input", summary: "好了。", evidence: [], questions: [{ id: "q", text: "六点半可以吗？", default: "六点半", blocking: true, reversible: false }] } } as never);
    await Bun.sleep(20);
    const says = () => a.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "今天冷吗？" } } as never);
    const news = () => a.log.append({ stream: "task:r1", origin: "partner", kind: "task_event", body: { taskId: "r1", role: "user", from: "partner", text: "路上有点堵", conversation: true } } as never);
    before ? (news(), says()) : (says(), news());
    await Bun.sleep(30);
    await a.stop();
    for (const reads of [before ? 0 : 1, 0]) {
      asked = 0;
      const b = up(async () => ({ text: '{"answers":[]}' }));
      await Bun.sleep(120);
      expect([before, b.decisions.openIds().length, asked]).toEqual([before, 1, reads]);
      await b.stop();
    }
  }
});

test("they tapped Not now on this PR's own question: open_pr opens nothing, until they say Go", async () => {
  const { core, opened, call } = boot();
  grant(core);
  core.decisions.decide(asksPr(core, "pr_open"), "hold");
  await Bun.sleep(20);
  expect(await call(GO)).toMatchObject({ ok: false, error: expect.stringContaining("Not now") });
  expect(opened).toHaveLength(0);
  // Their Go on a question nobody read may have been about anything; read to be for all of it, it settles that.
  core.decisions.decide(asksPr(core, "pr_open"), "go");
  await Bun.sleep(20);
  expect((await call(GO)).ok).toBe(false);
  readAs(core, "a_all", ["push_own_branch", "open_pr"]), cardOf(core, "d_all", "推上去并开 PR？", "a_all"), core.decisions.decide("d_all", "go");
  await Bun.sleep(20);
  expect((await call(GO)).ok).toBe(true);
});

test("its question is open, whatever step the task named: open_pr opens nothing", async () => {
  for (const step of ["pr_open", "ci_rerun", undefined]) {
    const { core, opened, call } = boot();
    grant(core);
    asksPr(core, step);
    await Bun.sleep(10);
    expect([step, (await call(GO)).ok, opened.length]).toEqual([step, false, 0]);
  }
});

test("a question read to be about something else is no reason: open_pr goes on beside it, and after a Not now to it", async () => {
  for (const end of [undefined, "hold"] as const) {
    const { core, opened, call } = boot();
    grant(core);
    core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a_lamp", taskId: TASK, question: "灯罩蓝还是绿？", would: "ask", why: "theirs", acts: ["own_work"], ms: 1 } } as never);
    core.log.append({ stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d_lamp", taskId: TASK, question: "灯罩蓝还是绿？", goLabel: "蓝", defaultOption: "hold", reversible: true, askRead: "a_lamp" } } as never);
    if (end) core.decisions.decide("d_lamp", end);
    await Bun.sleep(10);
    expect([end, (await call(GO)).ok, opened.length]).toEqual([end, true, 1]);
  }
});

test("they typed to this task to see it first, before or after the permission: open_pr opens nothing; nobody to read it, the same; other words don't hold it", async () => {
  for (const [text, reader, goes] of [["开 PR 之前先给我看一眼", sinceReader, false], ["开 PR 之前先给我看一眼", undefined, false], ["标题写短一点", undefined, false], ["标题写短一点", sinceReader, true]] as const)
    for (const first of [true, false]) {
      const { core, opened, call } = boot(reader && { askRead: reader });
      if (!first) grant(core), await Bun.sleep(5);
      types(core, text);
      await Bun.sleep(5);
      if (first) grant(core);
      expect([text, !!reader, first, (await call(GO)).ok, opened.length]).toEqual([text, !!reader, first, goes, goes ? 1 : 0]);
    }
});

const WHILE: [string, (core: ReturnType<typeof startCore>) => unknown][] = [
  ["they stop the task", (core) => core.log.append({ stream: `task:${TASK}`, origin: "user", kind: "task_event", body: { taskId: TASK, role: "system", text: "stopped", raw: { stands: true } } } as never)],
  ["they drop it", (core) => core.tasks.setState(TASK, "dropped", "cold")],
  ["they write to it", (core) => types(core, "等等")],
  ["they write in the conversation", (core) => core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "等等" } } as never)],
  ["they take it back", (core) => core.standing.hear("b", { kind: "revoke", action: "pr_open", quote: "PR 还是问我" }, new Date().toISOString())],
  ["they say to ask first", (core) => core.standing.hear("f", { kind: "grant", action: "ask_first", quote: "都先问我" }, new Date().toISOString())],
  ["another AI's look leaves a point open", (core) => core.log.append({ stream: `task:${TASK}`, origin: "task", kind: "report", body: { taskId: TASK, state: "blocked", summary: "好了", evidence: [], questions: [], look: { by: "codex", found: ["x"], left: ["it drops a column"] } } } as never)],
];
for (const wait of ["an old permission", "a line of theirs"] as const)
  for (const [name, happens] of [["nothing happens", undefined], ...WHILE] as [string, WHILE_FN | undefined][])
    test(`open_pr reads ${wait}, and ${name}: ${happens ? "nothing opens" : "it opens"}`, async () => {
      let on!: () => void;
      const gate = new Promise<void>((r) => (on = r));
      const old = wait === "an old permission" && { id: "st_o", action: "pr_open", orgs: ["nowledge-co"], text: "验证好就直接开 PR", createdAt: "2026-12-01T00:00:00Z" };
      const { core, opened, call } = boot(old ? { earnedAsk: async () => (await gate, { text: '{"allowed":"x","fits":true}' }) } : { askRead: async (p: string) => (await gate, await sinceReader(p)) }, old || undefined);
      if (old) core.log.append({ stream: "channel", origin: "user", kind: "user_msg", ts: "2026-12-01T00:00:00Z", body: { text: old.text } } as never), await Bun.sleep(5); // the Log stamps its own time: read after it was said, never in the same millisecond
      else types(core, "标题写短一点"), await Bun.sleep(5), grant(core);
      if (old) core.log.append({ stream: "asks", origin: "system", kind: "ask_read", body: { id: "a_go", taskId: TASK, question: "开 PR？", would: "go", why: "handed", acts: ["push_own_branch", "open_pr"], ms: 1 } } as never), await Bun.sleep(5);
      const p = call(GO);
      await Bun.sleep(20);
      expect(opened).toHaveLength(0);
      happens?.(core);
      on();
      await p;
      expect([name, opened.length]).toEqual([name, happens ? 0 : 1]);
    });
type WHILE_FN = (core: ReturnType<typeof startCore>) => unknown;
