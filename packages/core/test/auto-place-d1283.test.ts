// D1283: an Auto whose recorded place can't be read. hel, 2026-12-31: an Auto was proposed with
// place {kind:"repo", remote, device} and no folder, and every round died in
// "undefined is not an object (evaluating 'p.startsWith')" before a task existed. The records here
// have that shape with made-up names.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Place, RoutineTrigger, TaskCard } from "@ducter/protocol";
import { answerWakesPartner } from "@ducter/protocol/src/answer-wake.ts";
import { planPlace } from "../../runner/src/places.ts";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { openLog } from "../src/log.ts";
import { createMcpHub } from "../src/mcp.ts";
import { createRegistry } from "../src/registry.ts";
import { createRepoWhere, createRoundPlaces, type WhereComputer } from "../src/repo-where.ts";
import { triggersPartner } from "../src/core.ts";
import { createWork, placeOfCheck } from "../src/work.ts";
import { tempDir, tick } from "./helpers.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const flush = async () => {
  for (let i = 0; i < 15; i++) await tick();
};

/** What each computer holds: folders (a git repository or not), copies of repositories, and whether its git can read one. */
type Disk = Record<string, { folders?: Record<string, "repo" | "folder">; clones?: string[]; canRead?: boolean; offline?: true }>;
const NAMES: Record<string, string> = { local: "home", dev_a: "studio", dev_b: "attic" };
const broken = { kind: "repo", remote: "acme/widget", device: "dev_a" } as unknown as Place;
const hourly: RoutineTrigger = { kind: "time", every: "hours", hours: 1, time: "10:00", zone: "world", tz: "UTC" };

function world(disk: Disk, dir = tempDir()) {
  const clock = new FakeClock(Date.parse("2026-11-09T10:05:00Z"));
  cleanups.push(() => dir.cleanup());
  const computers = (): WhereComputer[] => Object.keys(disk).map((id) => ({ id, name: NAMES[id]!, home: id === "local", online: !disk[id]!.offline, build: 1 }));
  const folder = async (dev: string, path: string) => {
    if (disk[dev]?.offline) return "offline" as const;
    const kind = disk[dev]?.folders?.[path];
    return kind ? { exists: true, kind } : { exists: false };
  };
  const where = createRepoWhere({
    computers,
    async clones(dev, _remote, probe) {
      if (disk[dev]?.offline) return "offline";
      return { clones: (disk[dev]?.clones ?? []).map((path) => ({ path })), ...(probe ? { canRead: disk[dev]?.canRead ?? false } : {}) };
    },
    folder: folder as never,
    now: () => clock.now(),
    keepMs: 0,
  });
  const places = createRoundPlaces({ where, computers, folder: folder as never });
  const start = () => {
    const log = openLog({ path: join(dir.dir, "ducter.db"), persona: "default", clock });
    const tasks = createRegistry(log, clock);
    const opened: Place[] = [];
    let n = log.read({ kinds: ["task_open"], limit: 1000 }).length;
    const runner = {
      // As the real one: a place with no folder can't be planned.
      async openTask(input: { title: string; brief: string; place?: Place }) {
        const p = input.place ?? { kind: "none" as const };
        if (p.kind === "repo") p.repoPath.startsWith("~/");
        if (p.kind === "folder") p.path.startsWith("~/");
        opened.push(p);
        const taskId = `t${++n}`;
        log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_open", body: { taskId, title: input.title, project: "", place: p, harness: "claude-code", brief: input.brief } } as never);
        tasks.setState(taskId, "working", "hot");
        return tasks.get(taskId) as TaskCard;
      },
      async send() {
        return { delivered: "prompted" as const };
      },
      async interrupt() {},
    } as unknown as Runner;
    const work = createWork({ log, tasks, mcp: createMcpHub({ secret: "s" }), runner: () => runner, clock, persona: "default", minEveryMs: 1000, restartLookMs: 10, defaultZone: "UTC", roundPlaces: places });
    const bodies = <K extends "routine_run" | "decision" | "decision_resolved" | "routine">(k: K) => log.read({ kinds: [k], limit: 1000 }).map((e) => e.body as Bodies[K]);
    const asks = () => {
      const done = new Set(bodies("decision_resolved").map((d) => d.decisionId));
      return bodies("decision").filter((d) => d.roundPlace && !done.has(d.decisionId));
    };
    const close = () => (work.stop(), log.close());
    return { log, tasks, work, opened, bodies, asks, close, failed: () => bodies("routine_run").filter((r) => r.state === "failed") };
  };
  return { clock, dir, start, disk };
}

/** An Auto as the older version wrote it: on, with a place nobody checked. */
function old(w: ReturnType<typeof world>, place: Place, more: Partial<Bodies["routine"]> = {}) {
  const log = openLog({ path: join(w.dir.dir, "ducter.db"), persona: "default", clock: w.clock });
  const at = new Date(w.clock.now()).toISOString();
  log.append({ stream: "routine:rt1", origin: "schedule", kind: "routine", body: { routineId: "rt1", name: "Status watch", trigger: hourly, triggerWords: "every hour", brief: "Look at the status page", place, reports: "on_change", effect: "read_only", budget: { monthTokens: 1_000_000 }, state: "active", createdAt: at, reviewAt: new Date(w.clock.now() + 30 * DAY).toISOString(), ...more } } as never);
  log.close();
  const s = w.start();
  cleanups.push(() => s.close());
  return s;
}
const hours = async (w: ReturnType<typeof world>, n: number) => {
  for (let i = 0; i < n; i++) {
    w.clock.advance(60 * MIN);
    await flush();
  }
};
const send = (s: ReturnType<ReturnType<typeof world>["start"]>, form: Record<string, string>) =>
  s.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: s.asks()[0]!.decisionId, option: "reply", text: "x", form, by: "user" } });

test("a recorded repository with no folder is found by its address on its own computer, and kept", async () => {
  const w = world({ local: {}, dev_a: { clones: ["/src/widget"] } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(s.opened).toEqual([{ kind: "repo", device: "dev_a", repoPath: "/src/widget" }]);
  expect(s.failed()).toEqual([]);
  expect(s.work.routines.get("rt1")!.place).toEqual({ kind: "repo", device: "dev_a", repoPath: "/src/widget" });
});

test("no copy there but its git can read it: the round clones it", async () => {
  const w = world({ local: {}, dev_a: { canRead: true } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(s.opened[0]).toMatchObject({ kind: "repo", device: "dev_a", clone: "acme/widget" });
});

const cases: [string, Place, string[]][] = [
  ["a repository nobody can reach", broken, ["acme/widget", "studio"]],
  ["a repository with neither folder nor address", { kind: "repo", device: "dev_a" } as unknown as Place, []],
  ["an empty repository path", { kind: "repo", device: "dev_a", repoPath: "" }, []],
  ["a folder with no path", { kind: "folder", device: "dev_a" } as unknown as Place, []],
  ["a folder that was deleted", { kind: "folder", device: "dev_a", path: "/src/gone" }, ["/src/gone", "studio"]],
  ["a repository that was deleted", { kind: "repo", device: "dev_a", repoPath: "/src/gone" }, ["/src/gone", "studio"]],
  ["a computer that is no longer here", { kind: "folder", device: "dev_z", path: "/src/x" }, []],
];
for (const [name, place, says] of cases)
  test(`${name}: said once in plain words, with the ways out, and no more rounds`, async () => {
    const w = world({ local: {}, dev_a: {}, dev_b: {} });
    const s = old(w, place);
    await hours(w, 4);
    expect(s.opened).toEqual([]);
    expect(s.failed().length).toBe(1);
    expect(s.failed()[0]!.retryAt).toBeUndefined();
    expect(s.asks().length).toBe(1);
    const ask = s.asks()[0]!;
    for (const t of [s.failed()[0]!.reason!, ask.question]) {
      expect(t).not.toMatch(/undefined|startsWith|null|object/);
      for (const x of says) expect(t).toContain(x);
    }
    expect(ask.question).toContain("Status watch");
    expect(ask.form!.fields.map((f) => f.kind)).toEqual(["one", "text"]);
    expect(ask.form!.fields[0]!.options).toEqual(expect.arrayContaining(["home", "studio", "attic"]));
    expect(ask.holdLabel).toBeTruthy();
    // The computer that couldn't get the code is never picked for them.
    if (place === broken) expect(ask.form!.fields[0]!.value).toBeUndefined();
    expect(s.work.routines.get("rt1")).toMatchObject({ state: "paused", pausedBy: "system", pauseReason: "place" });
    // The card says it: the partner isn't woken to say it again.
    for (const e of s.log.read({ kinds: ["routine", "decision"], limit: 100 })) expect(triggersPartner(e)).toBe(false);
  });

test("the ask survives a restart, once; a folder and a computer answer it and the round runs", async () => {
  const w = world({ local: {}, dev_a: {}, dev_b: { folders: { "/work/widget": "repo" } } });
  let s = old(w, broken);
  await hours(w, 1);
  cleanups.pop();
  s.close();
  s = w.start();
  cleanups.push(() => s.close());
  await hours(w, 2);
  expect(s.asks().length).toBe(1);
  send(s, { computer: "attic", folder: "/work/widget" });
  await flush();
  expect(s.asks().length).toBe(0);
  expect(s.opened).toEqual([{ kind: "repo", device: "dev_b", repoPath: "/work/widget" }]);
  expect(s.work.routines.get("rt1")!.state).toBe("active");
});

test("another computer alone is enough when the repository is known", async () => {
  const w = world({ local: {}, dev_a: {}, dev_b: { canRead: true } });
  const s = old(w, broken);
  await hours(w, 1);
  send(s, { computer: "attic", folder: "" });
  await flush();
  expect(s.opened[0]).toMatchObject({ device: "dev_b", clone: "acme/widget" });
});

test("an answer that isn't there either is asked again, naming it; left stopped stays stopped", async () => {
  const w = world({ local: {}, dev_a: {} });
  const s = old(w, broken);
  await hours(w, 1);
  send(s, { computer: "home", folder: "/nope" });
  await flush();
  expect(s.asks().length).toBe(1);
  expect(s.asks()[0]!.question).toContain("/nope");
  expect(s.asks()[0]!.question).toContain("home");
  s.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: s.asks()[0]!.decisionId, option: "hold", by: "user" } });
  await hours(w, 3);
  expect(s.asks()).toEqual([]);
  expect(s.opened).toEqual([]);
  expect(s.failed().length).toBe(1);
  expect(s.work.routines.get("rt1")!.state).toBe("paused");
});

test("its page's own computer choice answers it too", async () => {
  const w = world({ local: {}, dev_a: {}, dev_b: { clones: ["/work/widget"], folders: { "/work/widget": "repo" } } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(await s.work.routines.workOn("rt1", "local")).toMatchObject({ ok: false, error: expect.stringContaining("acme/widget") });
  expect(await s.work.routines.workOn("rt1", "dev_b")).toEqual({ ok: true });
  await flush();
  expect(s.asks()).toEqual([]);
  expect(s.opened).toEqual([{ kind: "repo", device: "dev_b", repoPath: "/work/widget" }]);
  expect(await s.work.routines.workOn("rt1", "local")).toMatchObject({ ok: false });
});

test("their pick is carried out by code; their words still reach the partner", () => {
  const d = { decisionId: "d", question: "?", goLabel: "Go", defaultOption: "hold", reversible: false, roundPlace: { computers: [] } } as Bodies["decision"];
  expect(answerWakesPartner(d, { option: "reply", form: { folder: "/x" } })).toBe(false);
  expect(answerWakesPartner(d, { option: "hold" })).toBe(false);
  expect(answerWakesPartner(d, { option: "reply" })).toBe(true);
});

test("a place that names no folder is refused in words where it would be planned", async () => {
  for (const p of [broken, { kind: "repo", device: "dev_a", repoPath: "" }, { kind: "folder", device: "dev_a" }] as unknown as Place[]) await expect(planPlace(p, "t1", "x", "/tmp/none")).rejects.toThrow(/names no (repository )?folder/);
});

test("with one computer there is no other to offer: the folder alone is asked, never its missing code", async () => {
  const w = world({ local: {} });
  const s = old(w, { ...broken, device: "local" } as Place);
  await hours(w, 1);
  expect(s.asks()[0]!.form!.fields).toEqual([{ id: "folder", kind: "text", label: "Folder" }]);
});

test("ended by the person, the ask closes", async () => {
  const w = world({ local: {}, dev_a: {} });
  const s = old(w, broken);
  await hours(w, 1);
  s.work.routines.end("rt1");
  expect(s.asks()).toEqual([]);
});

test("a computer that is only away is no broken place: nothing is asked", async () => {
  const w = world({ local: {}, dev_a: { offline: true } });
  const s = old(w, { kind: "folder", device: "dev_a", path: "/src/x" });
  await hours(w, 1);
  expect(s.asks()).toEqual([]);
  expect(s.opened).toEqual([{ kind: "folder", device: "dev_a", path: "/src/x" }]);
});

test("a new Auto's place is checked as it is made: found by its address, or refused to its maker", async () => {
  const w = world({ local: {}, dev_a: { clones: ["/src/widget"] } });
  const s = w.start();
  cleanups.push(() => s.close());
  const input = { name: "Status watch", trigger: hourly, brief: "Look at the status page" };
  for (const how of ["make", "propose"] as const) {
    const v = await s.work.routines[how]({ ...input, place: broken });
    expect(v.place).toEqual({ kind: "repo", device: "dev_a", repoPath: "/src/widget" });
    await expect(s.work.routines[how]({ ...input, place: { kind: "repo", device: "dev_a" } as unknown as Place })).rejects.toThrow(/owner\/name/);
    await expect(s.work.routines[how]({ ...input, place: { kind: "folder", device: "dev_a", path: "/src/gone" } })).rejects.toThrow(/\/src\/gone.*studio|studio.*\/src\/gone/);
  }
});

test("a look for a task whose place names no folder doesn't die in a type error", () => {
  expect(placeOfCheck(broken)).toEqual({ device: "dev_a" });
  expect(placeOfCheck({ kind: "folder", device: "dev_a" } as unknown as Place)).toEqual({ device: "dev_a" });
});

test("rounds that fail the same way stop at three, and the partner hears what the error was", async () => {
  const w = world({ local: {}, dev_a: {} });
  const s = old(w, { kind: "none" });
  s.opened.push = () => {
    throw new Error("the engine is gone");
  };
  await hours(w, 6);
  expect(s.failed().length).toBeLessThanOrEqual(6);
  const paused = s.bodies("routine").at(-1)!;
  expect(paused).toMatchObject({ state: "paused", pauseReason: "failures", lastError: "the engine is gone" });
});
