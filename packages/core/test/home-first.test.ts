// D1315: a task's program never makes Ducter itself unreachable. A fake /proc and cgroup shaped like a
// small server's (8 GB, no swap) with a build in a unit of its own, a fake clock, nothing real touched.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHomeFirst, guard, heldFile, letGoLeft, PAUSE_MS, RETRY_MS } from "../src/home-first.ts";
import { createMemoryWatch, readRecords, CHILD_OOM_ADJ, type WatchFs } from "../src/memory-watch.ts";
import type { SlowedProgram } from "@ducter/protocol/src/internal.ts";
import { taskPlaces, taskPrograms, unitProcs, type FindOptions } from "../src/task-programs.ts";

const MB = 2 ** 20;
const UID = 1000;
const MANAGER = `/user.slice/user-${UID}.slice/user@${UID}.service`;
const HOME = `${MANAGER}/app.slice/ducter.service`;
const UNIT = `${MANAGER}/app.slice/build-x.service`;
const CG = "/sys/fs/cgroup";
const SCRATCH = "/h/.ducter/scratch/tsk1";

function machine() {
  const files = new Map<string, string>();
  const links = new Map<string, string>();
  const order: string[] = [];
  const guards: string[] = [];
  const procs = new Map<number, { unit: string; io: number }>();
  const disk = { in: 0 };
  let io = 0;
  const put = (p: string, s: string) => files.set(p, s);
  put("/proc/meminfo", `MemTotal: ${7.6 * 1024 * 1024} kB\nMemAvailable: ${3 * 1024 * 1024} kB\n`);
  put("/proc/self/cgroup", `0::${HOME}\n`);
  const sync = (unit: string) => put(`${CG}${unit}/cgroup.procs`, [...procs].filter(([, p]) => p.unit === unit).map(([pid]) => pid).join("\n"));
  const proc = (pid: number, ppid: number, name: string, o: { unit?: string; cwd?: string; pgrp?: number; tty?: number; rssMb?: number; state?: string } = {}) => {
    const f = Array(40).fill("0");
    Object.assign(f, { 0: o.state ?? "D", 1: ppid, 2: o.pgrp ?? pid, 4: o.tty ?? 0, 19: 1000 + pid });
    put(`/proc/${pid}/stat`, `${pid} (${name}) ${f.join(" ")}`);
    put(`/proc/${pid}/statm`, `9 ${(o.rssMb ?? 50) * 256} 0`);
    put(`/proc/${pid}/cmdline`, `/usr/bin/${name}\0--all\0`);
    put(`/proc/${pid}/oom_score_adj`, "100\n");
    put(`/proc/${pid}/cgroup`, `0::${o.unit ?? HOME}\n`);
    links.set(`/proc/${pid}/cwd`, o.cwd ?? "/h");
    procs.set(pid, { unit: o.unit ?? HOME, io: 0 });
    put(`/proc/${pid}/io`, "read_bytes: 0\nwrite_bytes: 0\n");
    sync(o.unit ?? HOME);
  };
  const moves = (pid: number, mb: number) => {
    const p = procs.get(pid)!;
    p.io += mb * MB;
    disk.in += mb * 1024;
    put(`/proc/${pid}/io`, `rchar: 1\nread_bytes: ${p.io}\nwrite_bytes: 0\n`);
  };
  const gone = (pid: number) => {
    for (const k of [...files.keys()]) if (k.startsWith(`/proc/${pid}/`)) files.delete(k);
    const u = procs.get(pid)!.unit;
    procs.delete(pid);
    sync(u);
  };
  const transient = (unit: string, body = "[Service]\n") => {
    put(`/run/user/${UID}/systemd/transient/${unit.split("/").pop()}`, body);
    put(`${CG}${unit}/cgroup.freeze`, "0\n");
  };
  const fs: WatchFs = {
    read: (p) => (p === "/proc/vmstat" ? `pgpgin ${disk.in}\npgpgout 0\n` : p === `${CG}${HOME}/io.pressure` ? `some avg10=0 total=${io}\nfull total=${io}\n` : p === `${CG}${HOME}/memory.pressure` ? "some avg10=0 total=0\n" : files.get(p)),
    write: (p, s) => (order.push(`${p.split("/").pop()}=${s.length > 3 ? "…" : s}`), files.set(p, s), true),
    list: (d) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${d}/`)).map((k) => k.slice(d.length + 1).split("/")[0]!))],
    link: (p) => links.get(p),
  };
  const say = (w: string) => void (guards.push(w), order.push(w));
  const guard = () => ({ pausing: () => say("pausing"), running: () => say("running"), done: () => say("done") });
  const clock = { t: Date.parse("2027-01-02T09:00:00Z") };
  return { files, links, fs, guard, order, guards, proc, moves, gone, transient, clock, put, stall: (ms: number) => void (io += ms * 1000), frozen: (u = UNIT) => files.get(`${CG}${u}/cgroup.freeze`)?.trim() === "1" };
}
const place = taskPlaces("/h/.ducter", (cwd) => (cwd.startsWith("/h/ducter/worktrees/") ? "/h/ducter/worktrees" : undefined));

/** The small server of 2027-01-02: Ducter, its agent, and a build the agent put in a unit of its own. */
function small() {
  const m = machine();
  m.proc(100, 1, "ducter", { rssMb: 1200 });
  m.proc(200, 100, "codex", { cwd: SCRATCH });
  m.transient(UNIT, `[Service]\nWorkingDirectory=${SCRATCH}/repo\n`);
  m.proc(500, 1, "cargo", { unit: UNIT, cwd: `${SCRATCH}/repo` });
  m.proc(501, 500, "rustc", { unit: UNIT, cwd: `${SCRATCH}/repo`, rssMb: 2500 });
  const lines: string[] = [];
  const found: SlowedProgram[] = [];
  const h = createHomeFirst({ dataDir: "/h/.ducter", role: "home", fs: m.fs, guard: m.guard, pid: 100, uid: UID, now: () => m.clock.t, place, everyMs: 0, log: (l) => lines.push(l), onFound: (p) => found.push(p) });
  /** One beat: starved (4 s late, all of it stood still) or well; `mb`: what the build moved unless it is paused. */
  const beat = (o: { starved?: boolean; late?: number; stalled?: number; mb?: number; pid?: number } = {}) => {
    const late = o.late ?? (o.starved ? 4000 : 0);
    m.clock.t += 1000 + late;
    m.stall(o.stalled ?? (o.starved ? 1000 + late : 0));
    if (!m.frozen() && m.files.has(`/proc/${o.pid ?? 501}/io`)) m.moves(o.pid ?? 501, o.mb ?? (o.starved ? 1200 : 240));
    h.beat();
  };
  return { m, h, beat, lines, found };
}

const HOLDER = "/h/.ducter/holders-home/a1/holder.json";
/** Two starved looks with one clear cause (or whatever `pid` is). */
const starve = (x: ReturnType<typeof small>, o: { pid?: number } = {}) => (x.beat(o), x.beat({ starved: true, ...o }), x.beat({ starved: true, ...o }));

describe("whose program it is", () => {
  const find = (m: ReturnType<typeof machine>, o: Partial<FindOptions> = {}) => taskPrograms({ dataDir: "/h/.ducter", role: "home", pid: 100, fs: m.fs, place, uid: UID, ...o }).map((p) => ({ unit: p.unit?.split("/").pop(), pids: p.procs.map((x) => x.pid).sort() }));

  test("a unit made on the fly in a task's folder, whole, and a command under its agent; never the agent and its tool links", () => {
    const { m } = small();
    m.proc(201, 200, "mcp-link", { cwd: SCRATCH, pgrp: 200 });
    m.proc(300, 200, "bash", { cwd: SCRATCH });
    m.proc(301, 300, "node", { cwd: SCRATCH, pgrp: 300 });
    expect(find(m)).toEqual([{ unit: undefined, pids: [300, 301] }, { unit: "build-x.service", pids: [500, 501] }]);
  });

  test("the person's own are left alone: a shell, a service, an app their desktop started, what shares Ducter's control group", () => {
    const m = machine();
    const at = (leaf: string) => `${MANAGER}/app.slice/${leaf}`;
    m.proc(100, 1, "ducter", { unit: at("tmux-spawn-1.scope") });
    m.proc(600, 1, "zsh", { unit: "/user.slice/user-1000.slice/session-4.scope", cwd: SCRATCH, tty: 34816 });
    m.proc(601, 600, "make", { unit: "/user.slice/user-1000.slice/session-4.scope", cwd: SCRATCH });
    // A service they installed: no file of a unit made on the fly.
    m.proc(610, 1, "syncd", { unit: at("syncd.service"), cwd: SCRATCH });
    // KDE starts every app as a unit made on the fly, here with a worktree open; D-Bus does the same.
    for (const [pid, leaf] of [[620, "app-code@1f.service"], [621, "dbus-:1.2-org.example.Edit@0.service"]] as const) {
      m.transient(at(leaf), "[Service]\nWorkingDirectory=/h/ducter/worktrees/app/fix\n");
      m.proc(pid, 1, "code", { unit: at(leaf), cwd: "/h/ducter/worktrees/app/fix" });
    }
    // Ducter started by hand in a tmux, a container or WSL shares its control group with the person's.
    m.proc(630, 1, "code-server", { unit: at("tmux-spawn-1.scope"), cwd: "/h/ducter/worktrees/app/fix" });
    // A unit somewhere that is no task's; one with a terminal; one whose first process came from the person's shell.
    m.transient(UNIT, "[Service]\nWorkingDirectory=/h/dev/own\n");
    m.proc(640, 1, "cargo", { unit: UNIT, cwd: "/h/dev/own" });
    m.transient(at("run-2.service"));
    m.proc(650, 1, "bash", { unit: at("run-2.service"), cwd: SCRATCH, tty: 34818 });
    m.transient(at("run-3.service"));
    m.proc(660, 600, "make", { unit: at("run-3.service"), cwd: SCRATCH });
    expect(find(m)).toEqual([]);
  });

  test("home and worker in one folder or one container: nothing of the other's Ducter or its agents", () => {
    const m = machine();
    const own = `${MANAGER}/app.slice/run-9.service`;
    m.put(HOLDER, JSON.stringify({ pid: 110 }));
    m.transient(own, `[Service]\nWorkingDirectory=${SCRATCH}\n`);
    m.proc(110, 1, "ducter", { unit: own, cwd: SCRATCH });
    m.proc(200, 110, "claude", { unit: own, cwd: SCRATCH });
    m.proc(900, 1, "ducter", { unit: own, cwd: SCRATCH });
    expect(find(m, { role: "worker", pid: 900 })).toEqual([]);
    // A Ducter nobody wrote down is known by being the same program as this one.
    const n = machine();
    n.transient(own, `[Service]\nWorkingDirectory=${SCRATCH}\n`);
    n.proc(700, 1, "ducter", { unit: own, cwd: SCRATCH });
    n.links.set("/proc/self/exe", "/h/.ducter/bin/ducter");
    n.links.set("/proc/700/exe", "/h/.ducter/bin/ducter (deleted)");
    expect(find(n)).toEqual([]);
    const h = createHomeFirst({ dataDir: "/h/.ducter", role: "worker", fs: m.fs, guard: m.guard, pid: 900, uid: UID, now: () => m.clock.t, place, everyMs: 0, log: () => {} });
    for (let i = 0; i < 4; i++) (m.clock.t += 5000), m.stall(5000), m.moves(200, 1200), h.beat();
    expect([h.slowed(), m.guards]).toEqual([[], []]);
  });
});

describe("a unit that starves Ducter is held back in turns", () => {
  test("two starved windows and a clear cause: paused, on record, with the shell told first; nothing is ended", () => {
    const { m, h, beat, lines, found } = small();
    beat();
    beat({ starved: true });
    expect(m.frozen()).toBe(false); // one window alone is a hiccup
    beat({ starved: true });
    expect(m.frozen()).toBe(true);
    // On disk, then with the shell, then paused: no way this process ends leaves it so.
    expect(m.order.slice(0, 3)).toEqual([`${heldFile("home")}=…`, "pausing", "cgroup.freeze=1"]);
    expect(JSON.parse(m.files.get(`/h/.ducter/${heldFile("home")}`)!)).toEqual([`${CG}${UNIT}`]);
    expect(found).toMatchObject([{ cwd: `${SCRATCH}/repo`, what: "rustc", unit: "build-x.service" }]);
    expect(h.slowed()).toEqual(found);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("held back in turns: rustc");
    expect(readRecords("/h/.ducter", m.fs)).toMatchObject([{ kind: "starved", unit: "build-x.service", top: [{ pid: 501, name: "rustc" }] }]);
  });

  test("while it starves Ducter every time, its turns stay short and so does each pause", () => {
    const x = small();
    starve(x);
    let ran = 0, paused = 0, longest = 0, since = 0;
    for (let i = 0; i < 100; i++) {
      const was = x.m.frozen();
      const t = x.m.clock.t;
      // Let go, it takes the disk at once: that beat is 1.5 s late.
      x.beat(was ? {} : { late: 1500, stalled: 2000, mb: 500 });
      if (was) (paused += x.m.clock.t - t), (since += x.m.clock.t - t);
      else (ran += x.m.clock.t - t), (since = 0);
      longest = Math.max(longest, since);
    }
    expect(ran / (ran + paused)).toBeLessThan(0.45); // the turn itself stretches by Ducter's own lateness
    expect(longest).toBeLessThanOrEqual(PAUSE_MS + 1000);
  });

  test("pressure over: it runs as before within a minute, and nothing is left on disk", () => {
    const x = small();
    starve(x);
    for (let i = 0; i < 40; i++) x.beat(x.m.frozen() ? {} : { late: 1500, stalled: 2000, mb: 500 });
    const t = x.m.clock.t;
    for (let i = 0; i < 200 && x.h.slowed().length; i++) x.beat({ mb: 240 }); // it still reads, and Ducter is well
    expect([x.h.slowed(), x.m.frozen()]).toEqual([[], false]);
    expect(x.m.clock.t - t).toBeLessThanOrEqual(60_000);
    expect(JSON.parse(x.m.files.get(`/h/.ducter/${heldFile("home")}`)!)).toEqual([]);
    expect(x.m.guards.at(-1)).toBe("done");
    expect(x.lines.at(-1)).toContain("runs as before");
  });

  test("it is past the part that read so much, or it has ended: let go for good", () => {
    const quiet = small();
    starve(quiet);
    const t = quiet.m.clock.t;
    for (let i = 0; i < 50 && quiet.h.slowed().length; i++) quiet.beat({ mb: 1 });
    expect(quiet.h.slowed()).toEqual([]);
    expect(quiet.m.clock.t - t).toBeLessThanOrEqual(15_000);
    const ended = small();
    starve(ended);
    for (let i = 0; i < 4; i++) ended.beat();
    ended.m.gone(500);
    ended.m.gone(501);
    for (let i = 0; i < 4; i++) ended.beat();
    expect(ended.h.slowed()).toEqual([]);
    expect(ended.lines.at(-1)).toContain("has ended");
  });

  test("late without waiting, waiting without being late, or no clear cause: nobody is touched", () => {
    const busy = small(); // Ducter's own loop is busy
    for (let i = 0; i < 20; i++) busy.beat({ late: 4000, stalled: 0, mb: 1200 });
    const waits = small(); // a fetch of Ducter's own in its control group
    for (let i = 0; i < 20; i++) waits.beat({ late: 0, stalled: 1000, mb: 1200 });
    const other = small(); // somebody else's backup does most of it
    other.m.proc(700, 1, "backup", { unit: "/system.slice/backup.service", cwd: "/" });
    for (let i = 0; i < 20; i++) other.m.moves(700, 2000), other.beat({ starved: true, mb: 1200 });
    const little = small(); // a slow disk, hardly used
    for (let i = 0; i < 20; i++) little.beat({ starved: true, mb: 5 });
    const temp = small(); // files it wrote and deleted before they reached the disk, beside that backup
    temp.m.proc(700, 1, "backup", { unit: "/system.slice/backup.service", cwd: "/" });
    for (let i = 1; i < 20; i++) temp.m.moves(700, 1200), temp.m.put("/proc/501/io", `read_bytes: 0\nwrite_bytes: ${i * 2000 * MB}\ncancelled_write_bytes: ${i * 2000 * MB}\n`), temp.beat({ starved: true, pid: 1 });
    for (const x of [busy, waits, other, little, temp]) expect([x.m.frozen(), x.found, x.h.slowed()]).toEqual([false, [], []]);
  });

  test("a unit's short-lived compilers count by what the unit read back, also those that ended", () => {
    const x = small();
    let pages = 0;
    const back = (mb: number) => x.m.put(`${CG}${UNIT}/memory.stat`, `workingset_refault_anon 0\nworkingset_refault_file ${(pages += mb * 256)}\n`);
    back(0);
    x.beat();
    x.m.proc(700, 1, "x", { unit: "/system.slice/x.service" });
    for (let i = 0; i < 2; i++) {
      x.m.gone(501);
      x.m.proc(501, 500, "rustc", { unit: UNIT, cwd: `${SCRATCH}/repo` });
      x.m.moves(700, 1200); // the same bytes as the disks count them
      back(1200);
      x.beat({ starved: true, mb: 0 });
    }
    expect(x.h.slowed()).toHaveLength(1);
  });
});

test("a command under the agent is never paused, tool link or build: it is named once", () => {
  const x = small();
  x.m.gone(500);
  x.m.gone(501);
  x.m.proc(300, 200, "bash", { cwd: SCRATCH });
  x.m.proc(301, 300, "tsc", { cwd: SCRATCH, pgrp: 300, rssMb: 900 });
  starve(x, { pid: 301 });
  for (let i = 0; i < 20; i++) x.beat({ starved: true, pid: 301 });
  expect([x.h.slowed(), x.m.guards, x.m.files.has(`/h/.ducter/${heldFile("home")}`)]).toEqual([[], [], false]);
  expect(x.found).toHaveLength(1);
  expect(x.found[0]).toMatchObject({ what: "tsc", cwd: SCRATCH });
  expect(x.found[0]!.unit).toBeUndefined();
  expect(x.lines).toEqual([expect.stringContaining("isn't paused, having no unit of its own: tsc")]);
  expect(readRecords("/h/.ducter", x.m.fs)).toMatchObject([{ kind: "starved", top: [{ name: "tsc" }] }]);
});

describe("nothing is left paused", () => {
  test("a full disk: tried once, then again a minute later, with one line; what is held already goes its turns", () => {
    const full = (x: ReturnType<typeof small>) => {
      const w = x.m.fs.write;
      const tries: number[] = [];
      x.m.fs.write = (p, s) => (p.includes("held-back") ? (tries.push(x.m.clock.t), false) : w(p, s));
      return { tries, over: () => void (x.m.fs.write = w) };
    };
    const a = small();
    const f = full(a);
    starve(a);
    while (a.m.clock.t - f.tries[0]! < RETRY_MS * 2.5) a.beat({ starved: true });
    expect([a.m.frozen(), a.m.guards, a.lines.length, a.found]).toEqual([false, [], 1, []]);
    expect(f.tries.length).toBeLessThanOrEqual(3);
    f.over();
    for (let i = 0; i < 20; i++) a.beat({ starved: true });
    expect(a.found).toHaveLength(1);
    const b = small();
    starve(b);
    full(b);
    for (let i = 0; i < 200 && b.h.slowed().length; i++) b.beat({ mb: 240 });
    expect([b.m.frozen(), b.h.slowed()]).toEqual([false, []]);
  });

  test("Ducter stopping lets it go; after a crash the next start does", () => {
    const a = small();
    starve(a);
    a.h.stop();
    expect(a.m.frozen()).toBe(false);
    const b = small();
    starve(b);
    expect(b.m.frozen()).toBe(true); // the process is gone here
    expect(letGoLeft("/h/.ducter", "home", b.m.fs)).toEqual([]);
    expect(b.m.frozen()).toBe(false);
    expect(JSON.parse(b.m.files.get(`/h/.ducter/${heldFile("home")}`)!)).toEqual([]);
  });

  test("a thaw that didn't take stays on record, and is tried again until it is seen", () => {
    const x = small();
    starve(x);
    const w = x.m.fs.write;
    let stuck = true;
    x.m.fs.write = (p, s) => (stuck && p.endsWith("cgroup.freeze") && s === "0" ? false : w(p, s));
    const record = () => JSON.parse(x.m.files.get(`/h/.ducter/${heldFile("home")}`)!);
    expect(letGoLeft("/h/.ducter", "home", x.m.fs)).toEqual([`${CG}${UNIT}`]);
    expect(record()).toEqual([`${CG}${UNIT}`]);
    for (let i = 0; i < 10; i++) x.beat();
    x.h.stop();
    expect([x.m.frozen(), record()]).toEqual([true, [`${CG}${UNIT}`]]);
    // The next start takes it over, and the first look in which it works ends it.
    const next = createHomeFirst({ dataDir: "/h/.ducter", role: "home", fs: x.m.fs, guard: x.m.guard, pid: 100, uid: UID, now: () => x.m.clock.t, place, everyMs: 0, log: () => {} });
    stuck = false;
    for (let i = 0; i < 7; i++) (x.m.clock.t += 1000), next.beat();
    expect([x.m.frozen(), record()]).toEqual([false, []]);
  });

  test("the shell itself: no new word for longer than a pause, or Ducter gone, and it runs again", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hold-"));
    const file = join(dir, "cgroup.freeze");
    const reads = async (want: string, ms: number) => {
      const until = Date.now() + ms;
      while (readFileSync(file, "utf8").trim() !== want && Date.now() < until) await Bun.sleep(20);
      return readFileSync(file, "utf8").trim();
    };
    try {
      const g = guard(dir, 0.5);
      writeFileSync(file, "1");
      g.pausing();
      expect(await reads("0", 5000)).toBe("0"); // Ducter hangs: nothing more is said
      g.pausing();
      await Bun.sleep(100);
      g.running();
      writeFileSync(file, "2");
      await Bun.sleep(900);
      expect(readFileSync(file, "utf8")).toBe("2"); // let go in time: the shell stays out of it
      g.done();
      expect(await reads("0", 5000)).toBe("0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("the memory watch marks and names a task's unit too", () => {
  const { m } = small();
  m.put("/proc/meminfo", `MemTotal: ${7.6 * 1024 * 1024} kB\nMemAvailable: ${300 * 1024} kB\n`);
  const w = createMemoryWatch({ dataDir: "/h/.ducter", fs: m.fs, pid: 100, everyMs: 0, log: () => {}, gc: () => {}, outside: unitProcs({ dataDir: "/h/.ducter", role: "home", pid: 100, fs: m.fs, place, uid: UID }) });
  expect(w.tick()!.top[0]).toMatchObject({ pid: 501, name: "rustc", rssMb: 2500 });
  expect(m.files.get("/proc/501/oom_score_adj")).toBe(String(CHILD_OOM_ADJ));
});
