// D1067: a round of an Auto with a goal is work, carried on in one task. hel, 2026-12-17: the
// Mem Vault maintenance Auto opened a fresh task every 30 minutes; each re-read everything,
// worked about five minutes on the same item and reported "No change", nine rounds in a row.
// Every routine round also carried the X / Reddit / Hacker News rules, whatever it was about.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, RoutineTrigger, TaskCard } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { openLog } from "../src/log.ts";
import { createMcpHub } from "../src/mcp.ts";
import { createRegistry } from "../src/registry.ts";
import { keepBriefAsk, keepEndAsk } from "../src/keeps.ts";
import { readsSites, SITES_BRIEF, WORK_ROUND } from "../src/routines.ts";
import { createWork } from "../src/work.ts";
import { openTask, tempDir, tick } from "./helpers.ts";

const HOUR = 3_600_000;
let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const flush = async () => {
  for (let i = 0; i < 20; i++) await tick();
};
const HOURLY: RoutineTrigger = { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "Asia/Shanghai" };

function setup(goal: string | undefined, o: { takesMs?: number; goOn?: (reports: string[]) => Promise<boolean>; asks?: boolean } = {}) {
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-12-17T00:00:00Z"));
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default", clock });
  const tasks = createRegistry(log, clock);
  const briefs: string[] = [];
  const sent: { taskId: string; text: string }[] = [];
  let n = 0;
  const done = (taskId: string) => {
    log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "done", summary: "#11961 修复已提 PR；#14319 等 Windows 真机。", evidence: [] } });
    tasks.setState(taskId, "done", "warm");
  };
  const runner = {
    async openTask(input: { title: string; brief: string }) {
      const taskId = `wr_${++n}`;
      briefs.push(input.brief);
      openTask(log, taskId, input.title, input.brief);
      tasks.setState(taskId, "working", "hot");
      if (!o.takesMs) done(taskId);
      else clock.setTimeout(() => done(taskId), o.takesMs);
      return tasks.get(taskId) as TaskCard;
    },
    async send(taskId: string, text: string) {
      sent.push({ taskId, text });
      tasks.setState(taskId, "working", "hot");
      if (!o.takesMs) queueMicrotask(() => done(taskId));
      else clock.setTimeout(() => done(taskId), o.takesMs);
      return { delivered: "prompted" as const };
    },
    async interrupt() {},
  } as unknown as Runner;
  const work = createWork({ log, tasks, mcp: createMcpHub({ secret: "s" }), runner: () => runner, clock, persona: "default", minEveryMs: 1000, restartLookMs: 10, defaultZone: "Asia/Shanghai" });
  tasks.setDecorator((x) => work.decorate(x));
  work.setKeepGoal(() => goal);
  if (o.goOn) work.setKeepGoOn((_id, reports) => o.goOn!(reports));
  cleanups.push(() => {
    work.stop();
    log.close();
    t.cleanup();
  });
  return { work, log, clock, briefs, sent };
}

test("a goal's rounds go on in the task of the round before, told to move on item by item", async () => {
  const { work, log, clock, briefs, sent } = setup("every item of #12701 assigned to wey-gu is done and verified");
  await work.routines.make({ name: "Mem Vault 本周维护", trigger: HOURLY, brief: "Work through #12701.", reports: "on_change", effect: "local" });
  await flush();
  for (let i = 0; i < 5; i++) {
    clock.advance(HOUR);
    await flush();
  }
  expect(briefs).toHaveLength(1);
  expect(briefs[0]).toContain(WORK_ROUND);
  expect(briefs[0]).not.toContain('"No change"');
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(new Set(sent.map((x) => x.taskId))).toEqual(new Set(["wr_1"]));
  expect(sent[0]!.text).toContain("next item you can advance");
  const runs = log.read({ kinds: ["routine_run"], limit: 100 }).map((e) => e.body as Bodies["routine_run"]);
  expect(runs.filter((r) => r.state === "started").length).toBe(1 + sent.length);
  expect(runs.filter((r) => r.state === "done").length).toBeGreaterThanOrEqual(2);
});

test("a routine without a goal still opens a fresh task per round, with its No change line", async () => {
  const { work, clock, briefs, sent } = setup(undefined);
  await work.routines.make({ name: "晨报", trigger: HOURLY, brief: "Morning brief.", reports: "on_change", effect: "local" });
  await flush();
  for (let i = 0; i < 3; i++) {
    clock.advance(HOUR);
    await flush();
  }
  expect(briefs.length).toBe(2);
  expect(sent).toHaveLength(0);
  expect(briefs[0]).toContain('"No change"');
  expect(briefs[0]).not.toContain(WORK_ROUND);
});

test("a goal's work that changes files no longer hears the X / Reddit / Hacker News rules; a read-only look still does", async () => {
  const { work, clock, briefs } = setup("every assigned bug fixed and verified");
  await work.routines.make({ name: "Mem Vault 维护", trigger: HOURLY, brief: "Fix the assigned bugs in nowledge-co/mem.", reports: "every", effect: "local" });
  await work.routines.make({ name: "增长线索", trigger: HOURLY, brief: "Find Hacker News and Reddit threads about personal memory.", reports: "every", effect: "read_only" });
  await flush();
  for (let i = 0; i < 2; i++) {
    clock.advance(HOUR);
    await flush();
  }
  const maint = briefs.find((b) => b.includes("assigned bugs"))!;
  const growth = briefs.find((b) => b.includes("Hacker News and Reddit threads"))!;
  expect(maint).not.toContain(SITES_BRIEF);
  expect(growth).toContain(SITES_BRIEF);
  expect(readsSites("看看 X 上大家怎么说")).toBe(true);
  expect(readsSites("Windows 真机，mem_fs 跨空间")).toBe(false);
});

test("D1113: a round may send out what the person's words ask for; the going-on task hears a changed brief once, whole", async () => {
  const { work, clock, briefs, sent } = setup("every assigned bug fixed and merged");
  const v = await work.routines.make({ name: "维护", trigger: HOURLY, brief: "Fix the assigned bugs; verify, then open the pull request.", reports: "on_change", effect: "local" });
  await flush();
  const round = async () => {
    const n = briefs.length + sent.length;
    for (let i = 0; i < 4 && briefs.length + sent.length === n; i++) {
      clock.advance(HOUR);
      await flush();
    }
  };
  while (!briefs.length) await round();
  expect(briefs[0]).toContain("send out what the user's words above ask for");
  expect(briefs[0]).not.toContain("send nothing out");
  await round();
  const taskId = sent.at(-1)!.taskId;
  expect(work.routines.standingOf(taskId)).toEqual([]);
  const id = (v as { routineId: string }).routineId;
  expect(work.routines.rebrief(id, "Open the pull request first, then verify.")).toBe(true);
  await round();
  // D1220: part of what its session is told once (runner/src/told.ts), never of each round.
  expect(sent.at(-1)!.text).not.toContain("This replaces the brief");
  expect(work.routines.standingOf(taskId)).toMatchObject([{ text: expect.stringContaining("This replaces the brief it began with:\n\nOpen the pull request first, then verify.") }]);
});

test("D1113: work with no testable end is still work; the rewrite sees rules said as when it speaks", async () => {
  const said = { title: "维护", said: "分给我的都修好", brief: "b" };
  expect(await keepEndAsk(async () => ({ text: '{"none":true,"work":"分给我的问题都修好并合并"}' }))(said)).toEqual({ none: true, work: "分给我的问题都修好并合并" });
  expect(await keepEndAsk(async () => ({ text: '{"none":true,"work":null}' }))(said)).toEqual({ none: true, work: null });
  let asked = "";
  await keepBriefAsk(async (p) => ((asked = p), { text: '{"brief":"x"}' }))({ title: "t", brief: "验证后开 PR", before: "a", said: "a", speaks: { before: "8 点", now: "8 点。先推 PR 再验收" }, lang: "zh" });
  expect(asked).toContain("<rules_now>8 点。先推 PR 再验收</rules_now>");
});

// D1115: hel, 2026-12-24. 27 drafts, an hourly clock, and each round did one item for 6 to 9 minutes and
// waited for the next hour with a build running.
const MIN = 60_000;
async function minutes(h: { clock: FakeClock }, n: number) {
  for (let i = 0; i < n; i += 5) {
    h.clock.advance(5 * MIN);
    for (let j = 0; j < 6; j++) await tick();
  }
}
const roundsOf = (log: ReturnType<typeof setup>["log"]) => log.read({ kinds: ["routine_run"], limit: 500 }).map((e) => e.body as Bodies["routine_run"]).filter((r) => r.state === "started");

test("D1115: a round that ends with work left goes on at once, in the same task; one that can't waits for the clock", async () => {
  let left = 4;
  const read: string[][] = [];
  const h = setup("every assigned bug fixed and merged", { takesMs: 10 * MIN, goOn: async (reports) => (read.push(reports), --left > 0) });
  await h.work.routines.make({ name: "维护", trigger: HOURLY, brief: "Fix the assigned bugs.", reports: "on_change", effect: "local" });
  await flush();
  for (let i = 0; i < 40 && !h.briefs.length; i++) await minutes(h, 5);
  // The first round and the three it goes on with: 40 minutes, inside the one hour.
  await minutes(h, 50);
  expect(h.briefs).toHaveLength(1);
  expect(h.sent).toHaveLength(3);
  expect(new Set(h.sent.map((x) => x.taskId))).toEqual(new Set(["wr_1"]));
  expect(h.sent[0]!.text).toContain("go on now");
  expect(h.sent[0]!.text).not.toContain("Next round (scheduled");
  expect(read).toHaveLength(4);
  expect(read.at(-1)!.length).toBe(3);
  // Nothing left it can move: the clock starts the next one.
  await minutes(h, 15);
  expect(h.sent).toHaveLength(4);
  expect(h.sent.at(-1)!.text).toContain("Next round (scheduled");
});

test("D1115: no answer, a round with nothing done, no goal, or a rhythm the person set from a round's end: the clock alone", async () => {
  const yes = async () => true;
  const cases: [string, string | undefined, Parameters<typeof setup>[1], RoutineTrigger][] = [
    ["no answer", "all fixed", { takesMs: 10 * MIN, goOn: async () => Promise.reject(new Error("no answer")) }, HOURLY],
    ["too short", "all fixed", { takesMs: MIN, goOn: yes }, HOURLY],
    ["no goal", undefined, { takesMs: 10 * MIN, goOn: yes }, HOURLY],
    ["their own gap", "all fixed", { takesMs: 10 * MIN, goOn: yes }, { ...HOURLY, after: true } as RoutineTrigger],
  ];
  for (const [name, goal, o, trigger] of cases) {
    const h = setup(goal, o);
    await h.work.routines.make({ name: "维护", trigger, brief: "Fix.", reports: "on_change", effect: "local" });
    await flush();
    for (let i = 0; i < 40 && !roundsOf(h.log).length; i++) await minutes(h, 5);
    await minutes(h, 45);
    expect([name, roundsOf(h.log).length]).toEqual([name, 1]);
  }
});

test("D1115: paused while it was being read stays paused", async () => {
  let answer: (v: boolean) => void = () => {};
  const h = setup("all fixed", { takesMs: 10 * MIN, goOn: () => new Promise((r) => (answer = r)) });
  const v = (await h.work.routines.make({ name: "维护", trigger: HOURLY, brief: "Fix.", reports: "on_change", effect: "local" })) as { routineId: string };
  await flush();
  for (let i = 0; i < 40 && !roundsOf(h.log).length; i++) await minutes(h, 5);
  await minutes(h, 12);
  h.work.routines.pause(v.routineId, "user");
  answer(true);
  await minutes(h, 90);
  expect(roundsOf(h.log)).toHaveLength(1);
});
