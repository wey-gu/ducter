// D947 (D481 for routines): an hourly routine whose run stays working never has
// its round looked at, so every later firing is skipped as previous_running in silence (19 rounds
// over 13 h, issue #580). A long round is never judged stuck from time alone: at most once a run,
// and then at most every LOOK_AGAIN_MS, its facts go to the partner as a `mend` of class "round",
// and the partner judges. A run waiting on the person is theirs to answer and is never handed over.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, LogEvent, RoutineTrigger, TaskCard } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { triggersPartner } from "../src/core.ts";
import { openLog } from "../src/log.ts";
import { LOOK_AGAIN_MS, lookAfterOf } from "../src/loops.ts";
import { createMcpHub } from "../src/mcp.ts";
import { createRegistry } from "../src/registry.ts";
import { createWork } from "../src/work.ts";
import { openTask, tempDir, tick } from "./helpers.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const flush = async () => {
  for (let i = 0; i < 20; i++) await tick();
};
/** Firings must settle one at a time: a firing during the same clock advance sees a run still opening. */
const hours = async (s: ReturnType<typeof setup>, n: number) => {
  for (let i = 0; i < n; i++) {
    s.clock.advance(HOUR);
    await flush();
  }
};

function setup() {
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-11-09T02:00:00Z")); // Mon 10:00 in Shanghai
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default", clock });
  const tasks = createRegistry(log, clock);
  let n = 0;
  const prefix = `lr${Math.random().toString(36).slice(2, 6)}_`;
  const runner = {
    async openTask(input: { title: string; brief: string }) {
      const taskId = `${prefix}${++n}`;
      openTask(log, taskId, input.title);
      tasks.setState(taskId, "working", "hot"); // it starts and stays working, never reports
      log.append({ stream: `task:${taskId}`, origin: "task", kind: "task_event", body: { taskId, role: "assistant", text: "reading the queue" } });
      return tasks.get(taskId) as TaskCard;
    },
    async send() {
      return { delivered: "prompted" as const };
    },
    async interrupt() {},
  } as unknown as Runner;
  const work = createWork({ log, tasks, mcp: createMcpHub({ secret: "s" }), runner: () => runner, clock, persona: "default", minEveryMs: 1000, restartLookMs: 10, defaultZone: "Asia/Shanghai" });
  tasks.setDecorator((x) => work.decorate(x));
  cleanups.push(() => {
    work.stop();
    log.close();
    t.cleanup();
  });
  const runs = () => log.read({ kinds: ["routine_run"], limit: 1000 }).map((e) => e.body as Bodies["routine_run"]);
  const started = () => runs().filter((r) => r.state === "started");
  const mends = (taskId: string) => log.read({ stream: `task:${taskId}`, kinds: ["mend"], limit: 100 }).map((e) => e.body as Bodies["mend"]);
  const startEvent = (routineId: string): LogEvent | undefined =>
    log.read({ stream: `routine:${routineId}`, kinds: ["routine_run"], limit: 100 }).find((e) => (e.body as Bodies["routine_run"]).state === "started");
  const task = (i: number) => `${prefix}${i}`;
  return { clock, log, tasks, work, runs, started, mends, startEvent, task };
}

const HOURLY: RoutineTrigger = { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "Asia/Shanghai" };

test("an hourly routine whose run stays working gets one round mend after its look budget, then one every LOOK_AGAIN_MS", async () => {
  const s = setup();
  const v = await s.work.routines.make({ name: "巡检", trigger: HOURLY, brief: "Check the queue.", reports: "on_change", effect: "read_only" });
  await flush();
  s.clock.advance(HOUR); // 11:00 Shanghai: the first run opens
  await flush();
  expect(s.started()).toHaveLength(1);
  const began = s.startEvent(v.routineId)!;

  // Its budget for a long round is three rhythms, at least two hours: here 3 h.
  expect(lookAfterOf(HOUR)).toBe(3 * HOUR);
  await hours(s, 3); // skips at 12:00, 13:00, 14:00; at exactly 3 h there is no look yet
  expect(s.mends(s.task(1))).toHaveLength(0);
  expect(s.runs().at(-1)).toMatchObject({ state: "skipped", reason: "previous_running" });

  await hours(s, 1); // 4 h: past the look budget
  const first = s.mends(s.task(1));
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ cls: "round", rung: "rethink", attempt: 1, tried: [], state: "ok" });
  // The same facts a loop's long round carries: when it began, its rhythm, its steps.
  expect(first[0]!.round).toMatchObject({ since: began.ts, everyMs: HOUR });
  expect(first[0]!.round!.steps.length).toBeGreaterThan(0);
  // It wakes the partner (principle 6): it is a hand-over, not a verdict.
  const mendEvent = s.log.read({ stream: `task:${s.task(1)}`, kinds: ["mend"] })[0]!;
  expect(triggersPartner(mendEvent)).toBe(true);
  // The skip is still logged, every firing.
  expect(s.runs().at(-1)).toMatchObject({ state: "skipped", reason: "previous_running" });

  // Once a run, then at most every LOOK_AGAIN_MS: five more hourly skips add none.
  await hours(s, 5);
  expect(s.mends(s.task(1))).toHaveLength(1);
  await hours(s, 1); // 6 h after the look
  expect(s.mends(s.task(1))).toHaveLength(2);
  expect(s.started()).toHaveLength(1); // never interrupted, never a second run
});

test("a run waiting on the person (needs_you) is theirs to answer, never handed over", async () => {
  const s = setup();
  const v = await s.work.routines.make({ name: "巡检", trigger: HOURLY, brief: "Check the queue.", reports: "on_change", effect: "read_only" });
  await flush();
  s.clock.advance(HOUR);
  await flush();
  expect(s.started()).toHaveLength(1);
  s.tasks.setState(s.task(1), "needs_you", "hot");
  await flush();
  await hours(s, 5);
  expect(s.mends(s.task(1))).toHaveLength(0);
  expect(s.runs().at(-1)).toMatchObject({ state: "skipped", reason: "previous_running" });
  expect(s.work.routines.get(v.routineId)!.running).toBe(s.task(1));
});

test("once the run's task is dropped, the next firing opens a fresh run", async () => {
  const s = setup();
  const v = await s.work.routines.make({ name: "巡检", trigger: HOURLY, brief: "Check the queue.", reports: "on_change", effect: "read_only" });
  await flush();
  s.clock.advance(HOUR);
  await flush();
  await hours(s, 4); // long enough for one look
  expect(s.mends(s.task(1))).toHaveLength(1);
  s.tasks.setState(s.task(1), "dropped", "parked", "the person dropped it");
  await flush();
  await hours(s, 1);
  expect(s.started()).toHaveLength(2);
  expect(s.work.routines.get(v.routineId)!.running).toBe(s.task(2));
});

// D1206: the author's daily Auto (2026-12-25): its round stopped on an expired sign-in with nothing
// running, and three mornings were skipped behind it before anyone heard.
const DAILY: RoutineTrigger = { kind: "time", every: "day", time: "11:00", zone: "world", tz: "Asia/Shanghai" };
test("a round that stopped with nothing running is looked at when the next one is due, not three rounds later", async () => {
  const s = setup();
  await s.work.routines.make({ name: "晨报", trigger: DAILY, brief: "Write the notes.", reports: "on_change", effect: "read_only" });
  await flush();
  await hours(s, 1);
  expect(s.started()).toHaveLength(1);
  s.tasks.setState(s.task(1), "blocked", "warm");
  await hours(s, 24);
  expect(s.mends(s.task(1))).toHaveLength(1);
  expect(s.mends(s.task(1))[0]).toMatchObject({ cls: "round", rung: "rethink" });
});

test("a daily round still at work the next day is left alone, as before", async () => {
  const s = setup();
  await s.work.routines.make({ name: "晨报", trigger: DAILY, brief: "Write the notes.", reports: "on_change", effect: "read_only" });
  await flush();
  await hours(s, 25);
  expect(s.mends(s.task(1))).toHaveLength(0);
});

test("a sign-in that comes back runs the held round at once, not at its next try", async () => {
  const s = setup();
  const v = await s.work.routines.make({ name: "晨报", trigger: DAILY, brief: "Write the notes.", reports: "on_change", effect: "read_only" });
  await flush();
  await hours(s, 1);
  s.tasks.setState(s.task(1), "failed", "parked", "Claude Code's sign-in ran out", { why: "signed_out", harness: "claude-code", device: "local", resume: true, midway: true });
  await flush();
  expect(s.runs().at(-1)).toMatchObject({ state: "failed" });
  expect(s.work.routines.get(v.routineId)?.backoff).toMatchObject({ trouble: "signin" });
  s.work.routines.signedBack();
  s.clock.advance(MIN);
  await flush();
  expect(s.started()).toHaveLength(2);
});
