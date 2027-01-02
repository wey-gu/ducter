// D1283: an Auto whose recorded place can't be read. hel, 2026-12-31: an Auto was proposed with
// place {kind:"repo", remote, device} and no folder, and every round died in
// "undefined is not an object (evaluating 'p.startsWith')" before a task existed. The records here
// have that shape with made-up names.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, Place, RoutineTrigger, TaskCard } from "@ducter/protocol";
import { answerWakesPartner } from "@ducter/protocol/src/answer-wake.ts";
import { planPlace } from "../../runner/src/places.ts";
import type { CantRead } from "@ducter/protocol/src/clones.ts";
import { answerClones } from "@ducter/protocol/src/clones.ts";
import type { GitLoginState } from "@ducter/protocol/src/git-login.ts";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { FakeClock } from "../src/clock.ts";
import { openLog } from "../src/log.ts";
import { createMcpHub } from "../src/mcp.ts";
import { createRegistry } from "../src/registry.ts";
import { folderInfo } from "@ducter/protocol/src/folder-info.ts";
import { createRepoWhere, createRoundPlaces, type WhereComputer } from "../src/repo-where.ts";
import { triggersPartner } from "../src/core.ts";
import { createWork, placeOfCheck } from "../src/work.ts";
import { tempDir, tick } from "./helpers.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** While it is pending, the look for where a round works isn't over. */
let looking: Promise<void> | undefined;
let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
});
const flush = async () => {
  for (let i = 0; i < 15; i++) await tick();
};

/** What each computer holds: folders (a git repository or not), copies of repositories, and whether its git can read one. */
type Disk = Record<string, { folders?: Record<string, "repo" | "folder">; clones?: string[]; canRead?: boolean; why?: CantRead; offline?: true; github?: "signed_out" | string }>;
const NAMES: Record<string, string> = { local: "home", dev_a: "studio", dev_b: "attic", dev_c: "loft", dev_d: "shed" };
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
      return { clones: (disk[dev]?.clones ?? []).map((path) => ({ path })), ...(probe ? { canRead: disk[dev]?.canRead ?? false, ...(disk[dev]?.why ? { why: disk[dev]!.why } : {}) } : {}) };
    },
    known: (dev) => disk[dev]?.clones ?? [],
    folder: folder as never,
    now: () => clock.now(),
    keepMs: 0,
  });
  const signs: Record<string, (s: GitLoginState) => void> = {};
  const github = async (dev: string, action: "status" | "start" | "wait"): Promise<GitLoginState> => {
    const g = disk[dev]?.github;
    if (action === "start") return { state: "code", code: "ABCD-1234", url: "https://github.com/login/device" };
    if (action === "wait") return new Promise((done) => (signs[dev] = done));
    return g === undefined ? { state: "no_gh" } : g === "signed_out" ? { state: "signed_out" } : { state: "signed_in", account: g };
  };
  const places = createRoundPlaces({ where, computers, folder: folder as never, github });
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
    const work = createWork({ log, tasks, mcp: createMcpHub({ secret: "s" }), runner: () => runner, clock, persona: "default", minEveryMs: 1000, restartLookMs: 10, defaultZone: "UTC", roundPlaces: { ...places, settle: async (...a) => (await looking, places.settle(...a)) } });
    const bodies = <K extends "routine_run" | "decision" | "decision_resolved" | "routine">(k: K) => log.read({ kinds: [k], limit: 1000 }).map((e) => e.body as Bodies[K]);
    const asks = () => {
      const done = new Set(bodies("decision_resolved").map((d) => d.decisionId));
      return bodies("decision").filter((d) => d.roundPlace && !done.has(d.decisionId));
    };
    const close = () => (work.stop(), log.close());
    return { log, tasks, work, opened, bodies, asks, close, failed: () => bodies("routine_run").filter((r) => r.state === "failed") };
  };
  return { clock, dir, start, disk, signs };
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
const go = (s: ReturnType<ReturnType<typeof world>["start"]>, place?: Bodies["decision_resolved"]["place"]) =>
  s.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: s.asks()[0]!.decisionId, option: "go", ...(place ? { place } : {}), by: "user" } });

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
    // Nothing would work anywhere: a folder is chosen, never typed into an empty box, and no computer is offered.
    expect(ask.form).toBeUndefined();
    expect(ask.roundPlace).toMatchObject({ act: "pick", on: [] });
    expect(ask.goLabel).toBe(ask.roundPlace!.pick!);
    expect(ask.holdLabel).toBeTruthy();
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
  go(s, { device: "dev_b", path: "/work/widget" });
  await flush();
  expect(s.asks().length).toBe(0);
  expect(s.opened).toEqual([{ kind: "repo", device: "dev_b", repoPath: "/work/widget" }]);
  expect(s.work.routines.get("rt1")!.state).toBe("active");
});

test("another computer alone is enough when the repository is known", async () => {
  const w = world({ local: {}, dev_a: {}, dev_b: { canRead: true } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(s.asks()[0]).toMatchObject({ goLabel: "Move to attic", roundPlace: { act: "move", on: [{ id: "dev_b" }] } });
  expect(s.asks()[0]!.question).toBe("“Status watch” is stopped: studio has no copy of acme/widget and can't download it. Run this Auto on attic, which can download the code?");
  go(s);
  await flush();
  expect(s.opened[0]).toMatchObject({ device: "dev_b", clone: "acme/widget" });
});

test("an answer that isn't there either is asked again, naming it; left stopped stays stopped", async () => {
  const w = world({ local: {}, dev_a: {} });
  const s = old(w, broken);
  await hours(w, 1);
  go(s, { device: "local", path: "/nope" });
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
  const d = { decisionId: "d", question: "?", goLabel: "Go", defaultOption: "hold", reversible: false, roundPlace: { act: "pick", on: [] } } as Bodies["decision"];
  expect(answerWakesPartner(d, { option: "go" })).toBe(false);
  expect(answerWakesPartner(d, { option: "hold" })).toBe(false);
  expect(answerWakesPartner(d, { option: "reply" })).toBe(true);
});

test("the computers that would do are offered, the ones that have the code first; the ones that wouldn't aren't", async () => {
  const w = world({ local: {}, dev_a: { why: "no_access", github: "ada" }, dev_b: { canRead: true }, dev_c: { clones: ["/c/widget"], folders: { "/c/widget": "repo" } }, dev_d: { clones: ["/d/widget"], offline: true } });
  const s = old(w, broken);
  await hours(w, 1);
  const ask = s.asks()[0]!;
  expect(ask.roundPlace!.on.map((c) => c.name)).toEqual(["loft", "attic", "shed"]);
  expect(ask.goLabel).toBe("Move to loft");
  expect(ask.question).toBe("“Status watch” is stopped: studio has no copy of acme/widget, and its GitHub account, ada, can't see it. Run this Auto on loft, which has the code?");
  expect(ask.roundPlace!.signIn).toBeUndefined();
  go(s, { device: "dev_b" });
  await flush();
  expect(s.opened[0]).toMatchObject({ device: "dev_b", clone: "acme/widget" });
});

test("only one that is away has it: it is offered as that, and the round waits for it there", async () => {
  const w = world({ local: {}, dev_a: {}, dev_d: { clones: ["/d/widget"], offline: true } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(s.asks()[0]!.question).toContain("shed has it but isn't connected now");
  go(s);
  await flush();
  expect(s.opened).toEqual([{ kind: "repo", device: "dev_d", repoPath: "/d/widget" }]);
});

const whys: [string, Disk[string], RegExp][] = [
  ["no such repository", { why: "not_found", github: "ada" }, /no such repository, or the account signed in there, ada, can't see it/],
  ["a full disk", { why: "full", github: "ada" }, /studio's disk is full/],
  ["no access, not GitHub's sign-in", { why: "no_access" }, /isn't allowed to download it/],
];
for (const [name, disk, says] of whys)
  test(`why it can't be fetched, in plain words: ${name}`, async () => {
    const w = world({ local: {}, dev_a: disk });
    const s = old(w, broken);
    await hours(w, 1);
    expect(s.asks()[0]!.question).toMatch(says);
    expect(s.asks()[0]!.roundPlace!.act).toBe("pick");
  });

test("no network there: no card; it goes on trying, and works once the network is back", async () => {
  const w = world({ local: {}, dev_a: { why: "network" }, dev_b: { canRead: true } });
  const s = old(w, broken);
  await hours(w, 6);
  expect(s.asks()).toEqual([]);
  expect(s.work.routines.get("rt1")!.state).toBe("active");
  expect(s.failed().at(-1)!.reason).toContain("tries again by itself");
  w.disk.dev_a = { canRead: true };
  await hours(w, 1);
  expect(s.opened[0]).toMatchObject({ device: "dev_a", clone: "acme/widget" });
});

test("not signed in to GitHub there: Go puts up the code's card, and signed in, the round runs by itself", async () => {
  const w = world({ local: {}, dev_a: { why: "no_access", github: "signed_out" } });
  const s = old(w, broken);
  await hours(w, 1);
  expect(s.asks()[0]).toMatchObject({ goLabel: "Sign in to GitHub on studio", roundPlace: { act: "sign_in" } });
  go(s);
  await flush();
  expect(s.asks().length).toBe(1);
  expect(s.asks()[0]!.deviceSignIn).toMatchObject({ service: "GitHub", code: "ABCD-1234", on: "studio" });
  w.disk.dev_a = { canRead: true, github: "ada" };
  w.signs.dev_a!({ state: "signed_in", account: "ada" });
  await flush();
  expect(s.asks()).toEqual([]);
  expect(s.bodies("decision_resolved").at(-1)).toMatchObject({ signedIn: true });
  expect(s.opened[0]).toMatchObject({ device: "dev_a", clone: "acme/widget" });
});

test("signed in as someone who can't see it: asked again, saying so; a new code when one ran out", async () => {
  const w = world({ local: {}, dev_a: { why: "no_access", github: "signed_out" } });
  const s = old(w, broken);
  await hours(w, 1);
  go(s);
  await flush();
  go(s);
  await flush();
  expect(s.asks()[0]!.deviceSignIn).toBeTruthy();
  w.disk.dev_a = { why: "not_found", github: "ada" };
  await s.work.routines.signedIn("dev_a"); // from anywhere: its Settings row, New task
  await flush();
  expect(s.asks().length).toBe(1);
  expect(s.asks()[0]!.question).toContain("ada");
  expect(s.asks()[0]!.roundPlace!.act).toBe("pick");
});

test("their words do what the buttons do: a computer, a folder, a sign-in; one that fails leaves the card standing", async () => {
  const w = world({ local: { folders: { "/h/widget": "repo" } }, dev_a: { why: "no_access", github: "signed_out" } });
  const s = old(w, broken);
  await hours(w, 1);
  s.log.append({ stream: "channel", origin: "user", kind: "decision_resolved", body: { decisionId: s.asks()[0]!.decisionId, option: "reply", text: "use /h/widget at home", by: "user" } });
  await flush();
  expect(s.work.routines.placeReplied("rt1")).toBe(true);
  expect(await s.work.routines.workOn("rt1", "local", "/h/nope")).toMatchObject({ ok: false });
  expect(s.asks().length).toBe(1);
  expect(await s.work.routines.signIn("rt1")).toEqual({ ok: true });
  expect(s.asks().map((a) => !!a.deviceSignIn)).toEqual([true]);
  expect(await s.work.routines.workOn("rt1", "local", "/h/widget")).toEqual({ ok: true });
  await flush();
  expect(s.asks()).toEqual([]);
  expect(s.opened).toEqual([{ kind: "repo", device: "local", repoPath: "/h/widget" }]);
});

test("a computer says why its git can't fetch, from git's own words, and a full disk", async () => {
  const said = (err: string, code = 128) => answerClones({ remote: "acme/widget", probe: true }, { home: "/none", spawn: async () => ({ code, err }), free: () => 10 });
  expect(await said("fatal: could not read Username for 'https://github.com': terminal prompts disabled")).toMatchObject({ canRead: false, why: "no_access" });
  expect(await said("remote: Repository not found.")).toMatchObject({ canRead: false, why: "not_found" });
  expect(await said("fatal: unable to access: Could not resolve host: github.com")).toMatchObject({ canRead: false, why: "network" });
  expect(await said("", 0)).toMatchObject({ canRead: false, why: "full" });
});

test("a place that names no folder is refused in words where it would be planned", async () => {
  for (const p of [broken, { kind: "repo", device: "dev_a", repoPath: "" }, { kind: "folder", device: "dev_a" }] as unknown as Place[]) await expect(planPlace(p, "t1", "x", "/tmp/none")).rejects.toThrow(/names no (repository )?folder/);
});

test("with one computer there is no other to offer: the folder alone is asked, never its missing code", async () => {
  const w = world({ local: {} });
  const s = old(w, { ...broken, device: "local" } as Place);
  await hours(w, 1);
  expect(s.asks()[0]!.roundPlace).toMatchObject({ act: "pick", on: [], at: "local" });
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

for (const how of ["pause", "end"] as const)
  test(`${how} while a round's place is being looked for: no round opens after, and nothing is asked`, async () => {
    for (const there of [true, false]) {
      const w = world({ local: {}, dev_a: { folders: there ? { "/code/app": "repo" } : {} } });
      const s = old(w, { kind: "repo", device: "dev_a", repoPath: "/code/app" });
      let found = () => {};
      looking = new Promise((r) => (found = r));
      await hours(w, 1);
      if (how === "pause") s.work.routines.pause("rt1", "user");
      else s.work.routines.end("rt1");
      found();
      looking = undefined;
      await flush();
      expect(s.opened).toEqual([]);
      expect(s.failed()).toEqual([]);
      expect(s.asks()).toEqual([]);
      expect(s.work.routines.get("rt1")).toMatchObject({ state: how === "pause" ? "paused" : "ended" });
    }
  });

test("another repository in the recorded folder isn't its code; a fork of it is", async () => {
  const comps = (): WhereComputer[] => [{ id: "h", name: "home", home: true, online: true, build: 1 }, { id: "dev_a", name: "studio", home: false, online: true, build: 1 }];
  const settle = async (info: object, more: object) => {
    const folder = async () => ({ exists: true, kind: "repo", ...info }) as never;
    const where = createRepoWhere({ computers: comps, clones: async () => ({ clones: [{ path: "/code/widget", name: "widget" }], canRead: true }) as never, folder, now: () => 0, keepMs: 0 } as never);
    const r = await createRoundPlaces({ where, computers: comps, folder }).settle({ kind: "repo", device: "dev_a", repoPath: "/code/app", ...more });
    return r.ok && r.place.kind === "repo" ? r.place.repoPath : r;
  };
  for (const said of [{ clone: "acme/widget" }, { remote: "acme/widget" }]) {
    expect(await settle({ remote: "github.com/acme/other" }, said)).toBe("/code/widget");
    expect(await settle({ remote: "github.com/acme/widget" }, said)).toBe("/code/app");
    // An older Ducter there names only its origin: one of the same name may be a fork of it, and stays.
    expect(await settle({ remote: "github.com/me/widget" }, said)).toBe("/code/app");
    expect(await settle({ remote: "github.com/me/widget", remotes: ["github.com/me/widget"] }, said)).toBe("/code/widget");
    expect(await settle({ remote: "github.com/me/widget", remotes: ["github.com/me/widget", "github.com/acme/widget"] }, said)).toBe("/code/app");
    expect(await settle({}, said)).toBe("/code/app"); // one that names none can't be told apart
  }
  expect(await settle({ remote: "github.com/acme/other" }, {})).toBe("/code/app");
});

test("a folder says every remote it has", async () => {
  const dir = tempDir();
  cleanups.push(() => dir.cleanup());
  const git = (...a: string[]) => expect(Bun.spawnSync(["git", "-C", dir.dir, ...a]).exitCode).toBe(0);
  git("init", "-q");
  git("remote", "add", "origin", "git@github.com:me/widget.git");
  expect((await folderInfo(dir.dir)).remotes).toEqual(["github.com/me/widget"]);
  git("remote", "add", "upstream", "https://github.com/acme/widget");
  expect(await folderInfo(dir.dir)).toMatchObject({ remote: "github.com/me/widget", remotes: ["github.com/me/widget", "github.com/acme/widget"] });
});
