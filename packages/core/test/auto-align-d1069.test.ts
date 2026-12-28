// D1069: an Auto runs where and with whom its last good round did. hel 2026-12-17: auto-sync's
// rounds ran on the home with Codex for a week; after a change to the defaults a round went to the
// author's Mac with Claude Code and failed to start.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Place, RoutineTrigger, TaskCard } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { openLog } from "../src/log.ts";
import { createMcpHub } from "../src/mcp.ts";
import { createRegistry } from "../src/registry.ts";
import { createWork } from "../src/work.ts";
import { tempDir, tick } from "./helpers.ts";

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

function setup(first: Place = { kind: "none", device: "local" }) {
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-12-17T00:00:00Z"));
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default", clock });
  const tasks = createRegistry(log, clock);
  const asked: { place?: Place; harness?: string }[] = [];
  let n = 0;
  // Where the runner would put a task asked with no place and no agent: the first on the home
  // with Codex, every later one (the defaults changed) on the Mac with Claude Code.
  const runner = {
    async openTask(input: { title: string; brief: string; place?: Place; harness?: string }) {
      const taskId = `al_${++n}`;
      asked.push({ ...(input.place ? { place: input.place } : {}), ...(input.harness ? { harness: input.harness } : {}) });
      const place = input.place?.device ? input.place : n === 1 ? first : { kind: "none" as const, device: "mac-m3" };
      const harness = input.harness ?? (n === 1 ? "codex" : "claude-code");
      log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title: input.title, project: "", place, harness, brief: input.brief } });
      tasks.setState(taskId, "working", "hot");
      log.append({ stream: `task:${taskId}`, origin: "task", kind: "report", body: { taskId, state: "done", summary: "No change.", evidence: [] } });
      tasks.setState(taskId, "done", "warm");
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
  return { work, clock, asked };
}

test("an Auto that names no computer or agent keeps the ones its last good round used", async () => {
  const { work, clock, asked } = setup();
  await work.routines.make({ name: "auto-sync", trigger: HOURLY, brief: "Sync the Autos kept in flow.", reports: "on_change", effect: "read_only" });
  await flush();
  for (let i = 0; i < 4; i++) {
    clock.advance(HOUR);
    await flush();
  }
  expect(asked.length).toBeGreaterThanOrEqual(3);
  expect(asked[0]).toEqual({}); // the first round is placed as any task is
  for (const a of asked.slice(1)) {
    expect(a.place?.device).toBe("local");
    expect(a.harness).toBe("codex");
  }
});

test("after Ducter moved, one that ran where Ducter ran still does: never pinned to the computer it left (D1211)", async () => {
  const { work, clock, asked } = setup({ kind: "none", device: "dev-old", dir: "/old/scratch/al_1" });
  await work.routines.make({ name: "auto-sync", trigger: HOURLY, brief: "Sync the Autos kept in flow.", reports: "on_change", effect: "read_only" });
  await flush();
  for (let i = 0; i < 4; i++) {
    clock.advance(HOUR);
    await flush();
  }
  expect(asked[1]).toEqual({ harness: "codex" });
});

test("an Auto that names its computer keeps its own words", async () => {
  const { work, clock, asked } = setup();
  await work.routines.make({ name: "nightly", trigger: HOURLY, brief: "Build nightly.", reports: "every", effect: "local", place: { kind: "none", device: "haswell" } });
  await flush();
  for (let i = 0; i < 3; i++) {
    clock.advance(HOUR);
    await flush();
  }
  for (const a of asked) {
    expect(a.place?.device).toBe("haswell");
  }
});
