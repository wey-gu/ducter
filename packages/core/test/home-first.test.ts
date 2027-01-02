// D1315: a task's program never makes Ducter itself unreachable. A fake /proc and cgroup shaped like a
// small server's (8 GB, no swap) with a build in a unit of its own, a fake clock, nothing real touched.
import { describe, expect, test } from "bun:test";
import { createHomeFirst, heldFile, letGoLeft, PAUSE_MS, type HoldSys } from "../src/home-first.ts";
import { createMemoryWatch, readRecords, CHILD_OOM_ADJ, type WatchFs } from "../src/memory-watch.ts";
import { holderPids, taskPlaces, taskPrograms } from "../src/task-programs.ts";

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
  const signals: string[] = [];
  const order: string[] = [];
  const guard: string[] = [];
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
  const sys: HoldSys = {
    signal: (pid, sig) => (signals.push(`${sig} ${pid}`), order.push(`${sig} ${pid}`), true),
    guard: () => ({ row: (r) => void (guard.push(JSON.stringify(r)), order.push("guard")), done: () => void guard.push("done") }),
  };
  const clock = { t: Date.parse("2027-01-02T09:00:00Z") };
  return { files, links, fs, sys, signals, order, guard, proc, moves, gone, transient, clock, put, stall: (ms: number) => void (io += ms * 1000), frozen: (u = UNIT) => files.get(`${CG}${u}/cgroup.freeze`)?.trim() === "1" };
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
  const changes: number[] = [];
  const h = createHomeFirst({ dataDir: "/h/.ducter", role: "home", fs: m.fs, sys: m.sys, pid: 100, uid: UID, now: () => m.clock.t, place, everyMs: 0, log: (l) => lines.push(l), onChange: (l) => changes.push(l.length) });
  /** One beat: starved (4 s late, all of it stood still) or well; `mb`: what the build moved unless it is paused. */
  const beat = (o: { starved?: boolean; late?: number; stalled?: number; mb?: number; pid?: number } = {}) => {
    const late = o.late ?? (o.starved ? 4000 : 0);
    m.clock.t += 1000 + late;
    m.stall(o.stalled ?? (o.starved ? 1000 + late : 0));
    if (!m.frozen() && m.files.has(`/proc/${o.pid ?? 501}/io`)) m.moves(o.pid ?? 501, o.mb ?? (o.starved ? 1200 : 240));
    h.beat();
  };
  return { m, h, beat, lines, changes };
}

describe("whose program it is", () => {
  const find = (m: ReturnType<typeof machine>) => taskPrograms({ fs: m.fs, roots: [100], place, uid: UID }).map((p) => ({ unit: p.unit?.split("/").pop(), pids: p.procs.map((x) => x.pid).sort() }));

  test("a unit made on the fly in a task's folder is the task's, whole; the agent itself and its tool links never are", () => {
    const { m } = small();
    m.proc(201, 200, "mcp-link", { cwd: SCRATCH, pgrp: 200 });
    m.proc(300, 200, "bash", { cwd: SCRATCH });
    m.proc(301, 300, "node", { cwd: SCRATCH, pgrp: 300 });
    expect(find(m)).toEqual([{ unit: undefined, pids: [300, 301] }, { unit: "build-x.service", pids: [500, 501] }]);
  });

  test("the person's own are left alone: a shell, an editor, a service, a unit that only looks in", () => {
    const m = machine();
    m.proc(100, 1, "ducter");
    // A shell over ssh in the task's folder, what runs in it, and a terminal on a desktop.
    m.proc(600, 1, "zsh", { unit: "/user.slice/user-1000.slice/session-4.scope", cwd: SCRATCH, tty: 34816 });
    m.proc(601, 600, "make", { unit: "/user.slice/user-1000.slice/session-4.scope", cwd: SCRATCH });
    m.proc(602, 1, "zsh", { unit: `${MANAGER}/app.slice/app-term-7.scope`, cwd: SCRATCH, tty: 34817 });
    // A service they installed (no file of a unit made on the fly), and an app whose helper only looks in.
    m.proc(610, 1, "syncd", { unit: `${MANAGER}/app.slice/syncd.service`, cwd: SCRATCH });
    m.transient(`${MANAGER}/app.slice/app-editor.service`);
    m.proc(620, 1, "editor", { unit: `${MANAGER}/app.slice/app-editor.service`, cwd: "/h" });
    m.proc(621, 620, "lsp", { unit: `${MANAGER}/app.slice/app-editor.service`, cwd: `${SCRATCH}/repo` });
    // A unit made on the fly somewhere that is no task's.
    m.transient(UNIT);
    m.proc(630, 1, "cargo", { unit: UNIT, cwd: "/h/dev/own" });
    expect(find(m)).toEqual([]);
  });

  test("under the sessions' own process, and what a finished command left in its control group", () => {
    const m = machine();
    const hold = `${MANAGER}/app.slice/run-r1.scope`;
    m.proc(100, 1, "ducter");
    m.put("/h/.ducter/holders-home/a1/holder.json", JSON.stringify({ pid: 110 }));
    m.proc(110, 1, "ducter", { unit: hold });
    m.proc(210, 110, "claude", { unit: hold, cwd: "/h/ducter/worktrees/app/fix" });
    m.proc(310, 1, "vite", { unit: hold, cwd: "/h/ducter/worktrees/app/fix" });
    expect(holderPids(m.fs, "/h/.ducter", "home")).toEqual([110]);
    expect(taskPrograms({ fs: m.fs, roots: [100, 110], place, uid: UID }).map((p) => p.procs.map((x) => x.pid))).toEqual([[310]]);
  });
});

describe("a program that starves Ducter is held back in turns", () => {
  test("two starved windows and a clear cause: paused, on record, with the shell told first; nothing is ended", () => {
    const { m, h, beat, lines, changes } = small();
    beat();
    beat({ starved: true });
    expect(m.frozen()).toBe(false); // one window alone is a hiccup
    beat({ starved: true });
    expect(m.frozen()).toBe(true);
    // On disk, then with the shell, then paused: no way this process ends leaves it so.
    expect(m.order.slice(0, 3)).toEqual([`${heldFile("home")}=…`, "guard", "cgroup.freeze=1"]);
    expect(JSON.parse(m.files.get(`/h/.ducter/${heldFile("home")}`)!)).toEqual([{ unit: `${CG}${UNIT}` }]);
    expect(h.slowed()).toMatchObject([{ cwd: `${SCRATCH}/repo`, what: "rustc", unit: "build-x.service" }]);
    expect(changes).toEqual([1]);
    expect(lines[0]).toContain("rustc");
    expect(lines[0]).toContain("build-x.service");
    expect(readRecords("/h/.ducter", m.fs)).toMatchObject([{ kind: "slowed", unit: "build-x.service", top: [{ pid: 501, name: "rustc" }] }]);
    expect(m.signals).toEqual([]);
  });

  test("while it starves Ducter every time, its turns stay short and so does each pause", () => {
    const { m, beat } = small();
    beat();
    beat({ starved: true });
    beat({ starved: true });
    let ran = 0;
    let paused = 0;
    let longest = 0;
    let since = 0;
    for (let i = 0; i < 100; i++) {
      const was = m.frozen();
      const t = m.clock.t;
      // Let go, it takes the disk at once: that beat is 1.5 s late.
      beat(was ? {} : { late: 1500, stalled: 2000, mb: 500 });
      if (was) (paused += m.clock.t - t), (since += m.clock.t - t);
      else (ran += m.clock.t - t), (since = 0);
      longest = Math.max(longest, since);
    }
    expect(ran / (ran + paused)).toBeLessThan(0.45); // the turn itself stretches by Ducter's own lateness
    expect(longest).toBeLessThanOrEqual(PAUSE_MS + 1000);
  });

  test("pressure over: it runs as before within a minute, and nothing is left on disk", () => {
    const { m, h, beat, changes, lines } = small();
    beat();
    beat({ starved: true });
    beat({ starved: true });
    // Long trouble first: that makes each step back up slower, never endless.
    for (let i = 0; i < 40; i++) beat(m.frozen() ? {} : { late: 1500, stalled: 2000, mb: 500 });
    const t = m.clock.t;
    for (let i = 0; i < 200 && h.slowed().length; i++) beat({ mb: 240 }); // it still reads, and Ducter is well
    expect(h.slowed()).toEqual([]);
    expect(m.clock.t - t).toBeLessThanOrEqual(60_000);
    expect(m.frozen()).toBe(false);
    expect(JSON.parse(m.files.get(`/h/.ducter/${heldFile("home")}`)!)).toEqual([]);
    expect(m.guard.at(-1)).toBe("done");
    expect(changes).toEqual([1, 0]);
    expect(lines.at(-1)).toContain("runs as before");
  });

  test("it is past the part that read so much: two quiet turns let it go for good", () => {
    const { m, h, beat } = small();
    beat();
    beat({ starved: true });
    beat({ starved: true });
    const t = m.clock.t;
    for (let i = 0; i < 50 && h.slowed().length; i++) beat({ mb: 1 });
    expect(h.slowed()).toEqual([]);
    expect(m.clock.t - t).toBeLessThanOrEqual(15_000);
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
    for (const x of [busy, waits, other, little]) expect([x.m.frozen(), x.m.signals, x.h.slowed()]).toEqual([false, [], []]);
  });

  test("a unit's short-lived compilers count by what the unit read back, also those that ended", () => {
    const { m, h, beat } = small();
    let pages = 0;
    const back = (mb: number) => m.put(`${CG}${UNIT}/memory.stat`, `workingset_refault_anon 0\nworkingset_refault_file ${(pages += mb * 256)}\n`);
    back(0);
    beat();
    for (let i = 0; i < 2; i++) {
      m.gone(501);
      m.proc(501, 500, "rustc", { unit: UNIT, cwd: `${SCRATCH}/repo` });
      m.moves(500, 0);
      m.proc(700, 1, "x", { unit: "/system.slice/x.service" });
      m.moves(700, 1200); // the same bytes as the disks count them
      back(1200);
      beat({ starved: true, mb: 0 });
    }
    expect(h.slowed()).toHaveLength(1);
  });

  test("a command under the agent: its own processes are stopped by signal and go on; one stopped before isn't ours", () => {
    const { m, h, beat } = small();
    m.gone(500);
    m.gone(501);
    m.proc(300, 200, "bash", { cwd: SCRATCH });
    m.proc(301, 300, "tsc", { cwd: SCRATCH, pgrp: 300, rssMb: 900 });
    m.proc(302, 300, "gdbd", { cwd: SCRATCH, pgrp: 300, state: "T" });
    beat({ pid: 301 });
    beat({ starved: true, pid: 301 });
    beat({ starved: true, pid: 301 });
    expect(m.signals).toEqual(["SIGSTOP 300", "SIGSTOP 301"]);
    h.stop();
    expect(m.signals.slice(2)).toEqual(["SIGCONT 300", "SIGCONT 301"]);
  });

  test("Ducter stopping lets it go; after a crash the next start does, and only what is still that program", () => {
    const a = small();
    a.beat();
    a.beat({ starved: true });
    a.beat({ starved: true });
    a.h.stop();
    expect(a.m.frozen()).toBe(false);
    const b = small();
    b.beat();
    b.beat({ starved: true });
    b.beat({ starved: true });
    expect(b.m.frozen()).toBe(true); // the process is gone here
    expect(letGoLeft("/h/.ducter", "home", b.m.fs, b.m.sys)).toBe(1);
    expect(b.m.frozen()).toBe(false);
    expect(letGoLeft("/h/.ducter", "home", b.m.fs, b.m.sys)).toBe(0);
    // A pid another program has by now is not signalled.
    b.m.put(`/h/.ducter/${heldFile("worker")}`, JSON.stringify([{ procs: [{ pid: 501, start: 1501 }, { pid: 500, start: 7 }] }]));
    letGoLeft("/h/.ducter", "worker", b.m.fs, b.m.sys);
    expect(b.m.signals).toEqual(["SIGCONT 501"]);
  });

  test("the program ends while it is held: it is off the list", () => {
    const { m, h, beat, lines } = small();
    beat();
    beat({ starved: true });
    beat({ starved: true });
    for (let i = 0; i < 4; i++) beat();
    m.gone(500);
    m.gone(501);
    for (let i = 0; i < 4; i++) beat();
    expect(h.slowed()).toEqual([]);
    expect(lines.at(-1)).toContain("has ended");
  });
});

test("the memory watch marks and names a task's program outside its own unit too", () => {
  const { m } = small();
  m.put("/proc/meminfo", `MemTotal: ${7.6 * 1024 * 1024} kB\nMemAvailable: ${300 * 1024} kB\n`);
  const w = createMemoryWatch({ dataDir: "/h/.ducter", fs: m.fs, pid: 100, everyMs: 0, log: () => {}, gc: () => {}, outside: (all) => taskPrograms({ fs: m.fs, roots: [100], place, uid: UID, all }).flatMap((p) => p.procs) });
  expect(w.tick()!.top[0]).toMatchObject({ pid: 501, name: "rustc", rssMb: 2500 });
  expect(m.files.get("/proc/501/oom_score_adj")).toBe(String(CHILD_OOM_ADJ));
});
