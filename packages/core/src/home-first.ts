// D1315: a task's program never makes Ducter itself unreachable on the computer it runs on (Linux).
//
// A small server (8 GB, no swap), 2027-01-02: a task judged light started a full build in a unit of its
// own. At that unit's memory limit the compiler evicted and read back its own files without end, 570 GB in
// 40 minutes. Ducter's own pages waited behind it on the one disk, and every client was cut off for half an hour.
//
// No limit that needs no root helps there: a user's services get no io controller, a disk without a
// scheduler has no io priorities, and memory.low counts only as far as every control group above grants it.
// What an ordinary user can do is pause their own programs. So:
//  - every second Ducter reads how long its own control group stood still for disk or memory (PSI) and
//    how late it was itself. Both together, for two windows running, is being starved; either alone isn't
//    (a busy loop is late without waiting; a git fetch of Ducter's own waits without being late);
//  - only then it looks for the cause: a task's program (task-programs.ts) that did at least half of all
//    that moved on this computer's disks between the two windows. Nobody that clear: nothing happens;
//  - that program is paused and let go in turns. A turn that leaves Ducter well makes the next one longer,
//    until it runs as it did; a turn that doesn't makes it short again. Nothing is ever ended.
// What is paused is on disk before it is paused, so a start after a crash lets it go; and a small
// shell holds the other end of a pipe and lets it go the moment this process is gone.
import { spawn } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SlowedProgram } from "@ducter/protocol/src/internal.ts";
import { allProcs, appendRecord, cgroupDir, describe, parseMeminfo, readProc, realFs, type MemRecord, type Proc, type WatchFs } from "./memory-watch.ts";
import { biggest, holderPids, taskPlaces, taskPrograms, type TaskProgram } from "./task-programs.ts";

export const BEAT_MS = 1_000;
/** One look at whether Ducter is starved. */
export const WINDOW_MS = 5_000;
/** Starved: this share of a window stood still for disk or memory, and a beat came this late. Measured: see D1315. */
export const STARVED_SHARE = 0.3;
export const STARVED_LATE_MS = 1_000;
/** Well again: under both of these. Between the two, things stay as they are. */
export const WELL_SHARE = 0.1;
export const WELL_LATE_MS = 400;
/** The cause did at least this share of all the disk's traffic, and at least this much a second. */
export const CAUSE_SHARE = 0.5;
export const CAUSE_RATE = 10 * 2 ** 20;
/** A pause. Short: a server it runs, a link it holds and the agent waiting on it all outlast it. */
export const PAUSE_MS = 4_000;
export const RUN_MS = 1_000;
/** A turn this long that leaves Ducter well ends it. */
export const RUN_FREE_MS = 8_000;

export const heldFile = (role: "home" | "worker") => `held-back-${role}.json`;
type HeldRow = { unit?: string; procs?: { pid: number; start: number }[] };

/** Signals and the shell that outlives this process (tests use their own). */
export interface HoldSys {
  signal(pid: number, sig: "SIGSTOP" | "SIGCONT"): boolean;
  /** Lets everything in the last row go once this process is gone; done: it ends, having nothing to do. */
  guard(): { row(r: HeldRow): void; done(): void };
}

const GUARD = `trap '' TERM HUP INT
u=; p=
while IFS= read -r l; do case "$l" in "u "*) u=\${l#u };; "p "*) p=\${l#p };; esac; done
[ -n "$u" ] && echo 0 > "$u"
[ -n "$p" ] && kill -CONT $p
exit 0`;

export const realSys: HoldSys = {
  signal(pid, sig) {
    try {
      return process.kill(pid, sig);
    } catch {
      return false;
    }
  },
  guard() {
    const p = spawn("/bin/sh", ["-c", GUARD], { stdio: ["pipe", "ignore", "ignore"], detached: true });
    p.on("error", () => {});
    p.stdin?.on("error", () => {});
    p.unref();
    (p.stdin as unknown as { unref?: () => void } | null)?.unref?.();
    const say = (r: HeldRow) => p.stdin?.write(`u ${r.unit ? join(r.unit, "cgroup.freeze") : ""}\np ${(r.procs ?? []).map((x) => x.pid).join(" ")}\n`);
    return { row: say, done: () => (say({}), p.stdin?.end()) };
  },
};

const frozen = (fs: WatchFs, unit: string) => fs.read(join(unit, "cgroup.freeze"))?.trim() === "1";

/** Lets go what a row names: only what is still that program and still paused. */
function letGo(fs: WatchFs, sys: HoldSys, r: HeldRow): void {
  if (r.unit && frozen(fs, r.unit)) fs.write(join(r.unit, "cgroup.freeze"), "0");
  for (const p of r.procs ?? []) if (readProc(fs, p.pid)?.start === p.start) sys.signal(p.pid, "SIGCONT");
}

function save(fs: WatchFs, file: string, rows: HeldRow[]): boolean {
  const text = JSON.stringify(rows);
  if (fs !== realFs) return fs.write(file, text);
  try {
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

/** At a start: what an earlier process paused and never let go. How many there were. */
export function letGoLeft(dataDir: string, role: "home" | "worker", fs: WatchFs = realFs, sys: HoldSys = realSys): number {
  const file = join(dataDir, heldFile(role));
  let rows: HeldRow[] = [];
  try {
    const j = JSON.parse(fs.read(file) ?? "[]");
    if (Array.isArray(j)) rows = j;
  } catch {}
  if (!rows.length) return 0;
  for (const r of rows) letGo(fs, sys, r);
  save(fs, file, []);
  return rows.length;
}

/** Microseconds a control group stood still so far, for its disk and for its memory ("some total="). */
function stalled(fs: WatchFs, cg: string): { io: number; mem: number } | undefined {
  const of = (f: string) => {
    const m = /^some .*total=(\d+)/m.exec(fs.read(join(cg, f)) ?? "");
    return m ? Number(m[1]) : undefined;
  };
  const io = of("io.pressure");
  const mem = of("memory.pressure");
  return io === undefined && mem === undefined ? undefined : { io: io ?? 0, mem: mem ?? 0 };
}

/** Bytes all disks moved since boot (/proc/vmstat counts kilobytes). */
function diskTraffic(fs: WatchFs): number | undefined {
  const t = fs.read("/proc/vmstat") ?? "";
  const of = (k: string) => Number(new RegExp(`^${k} (\\d+)`, "m").exec(t)?.[1] ?? NaN);
  const n = (of("pgpgin") + of("pgpgout")) * 1024;
  return Number.isFinite(n) ? n : undefined;
}

interface Moved {
  /** By process, as `pid:start`. */
  by: Map<string, number>;
  /** File pages its unit evicted and read back, in bytes: counted for what has already ended in it, too. */
  back: number;
}
const movedBy = (fs: WatchFs, p: TaskProgram, pageKb: number): Moved => {
  const by = new Map<string, number>();
  for (const x of p.procs) {
    const io = fs.read(`/proc/${x.pid}/io`);
    const of = (k: string) => Number(new RegExp(`^${k}: (\\d+)`, "m").exec(io ?? "")?.[1] ?? 0);
    by.set(`${x.pid}:${x.start}`, of("read_bytes") + of("write_bytes"));
  }
  const back = p.unit ? Number(/^workingset_refault_file (\d+)/m.exec(fs.read(join(p.unit, "memory.stat")) ?? "")?.[1] ?? 0) * pageKb * 1024 : 0;
  return { by, back };
};
/** A process that wasn't there at the first look began since: all it moved counts. */
const movedSince = (a: Moved | undefined, b: Moved): number => {
  let n = 0;
  for (const [k, v] of b.by) n += Math.max(0, v - (a?.by.get(k) ?? 0));
  return a ? Math.max(n, b.back - a.back) : 0;
};

export interface HomeFirstOptions {
  dataDir: string;
  role: "home" | "worker";
  fs?: WatchFs;
  sys?: HoldSys;
  pid?: number;
  uid?: number;
  now?: () => number;
  log?: (line: string) => void;
  place?: (cwd: string) => boolean;
  pageKb?: number;
  /** What is held back changed: one began, or one runs as before. */
  onChange?: (list: SlowedProgram[]) => void;
  /** 0: no timer (tests call beat). */
  everyMs?: number;
}

export interface HomeFirst {
  beat(): void;
  /** What is held back now. */
  slowed(): SlowedProgram[];
  /** Everything runs again, and nothing more is looked at. */
  stop(): void;
}

interface Held {
  program: TaskProgram;
  row: HeldRow;
  paused: boolean;
  /** When this turn (or pause) began, and where the counters stood. */
  at: number;
  run: number;
  /** Turns in a row that left Ducter well at this length, and how often one didn't: each makes the next step up slower. */
  well: number;
  bad: number;
  /** Turns in a row in which it hardly moved anything. */
  quiet: number;
  was: { io: number; mem: number };
  late: number;
  guard: ReturnType<HoldSys["guard"]>;
  moved: Moved;
  view: SlowedProgram;
}

export function createHomeFirst(o: HomeFirstOptions): HomeFirst {
  const fs = o.fs ?? realFs;
  const sys = o.sys ?? realSys;
  const pid = o.pid ?? process.pid;
  const now = o.now ?? Date.now;
  const log = o.log ?? ((l: string) => console.warn(l));
  const pageKb = o.pageKb ?? 4;
  const place = o.place ?? taskPlaces(o.dataDir);
  const cg = cgroupDir(fs.read("/proc/self/cgroup"));
  const file = join(o.dataDir, heldFile(o.role));
  const held = new Map<string, Held>();
  let last: number | undefined;
  let windowAt = 0;
  let windowWas: { io: number; mem: number } | undefined;
  let windowLate = 0;
  /** Since the first starved window: who had moved what by then. */
  let first: { at: number; disk: number | undefined; by: Map<string, Moved> } | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;

  const find = () => taskPrograms({ fs, roots: [pid, ...holderPids(fs, o.dataDir, o.role)], place, ...(o.uid !== undefined ? { uid: o.uid } : {}), pageKb, all: allProcs(fs, pageKb) });
  const share = (was: { io: number; mem: number }, is: { io: number; mem: number }, ms: number) => (ms > 0 ? Math.max(is.io - was.io, is.mem - was.mem) / 1000 / ms : 0);
  const starved = (s: number, late: number) => s >= STARVED_SHARE && late >= STARVED_LATE_MS;
  const fine = (s: number, late: number) => s < WELL_SHARE && late < WELL_LATE_MS;
  const slowed = () => [...held.values()].map((h) => ({ ...h.view }));
  const write = () => save(fs, file, [...held.values()].map((h) => h.row));

  const pause = (h: Held, t: number) => {
    const { unit, procs } = h.program;
    // Stopped already (a debugger, the task itself) isn't ours to let go again.
    const ours = unit ? [] : procs.filter((p) => p.start !== undefined && p.state !== "T" && p.state !== "t").map((p) => ({ pid: p.pid, start: p.start! }));
    if (unit && frozen(fs, unit)) return;
    h.row = unit ? { unit } : { procs: ours };
    // On disk, and with the shell, before anything stops: no way this process ends leaves it paused.
    if (!write()) return;
    h.guard.row(h.row);
    h.paused = unit ? fs.write(join(unit, "cgroup.freeze"), "1") : ours.map((p) => sys.signal(p.pid, "SIGSTOP")).some(Boolean);
    h.at = t;
  };
  const resume = (h: Held, t: number, is: { io: number; mem: number }) => {
    letGo(fs, sys, h.row);
    Object.assign(h, { paused: false, at: t, was: is, late: 0 });
  };
  const end = (key: string, why: string) => {
    const h = held.get(key);
    if (!h) return;
    letGo(fs, sys, h.row);
    held.delete(key);
    write();
    h.guard.done();
    log(`[memory] ${h.view.what} (${h.view.unit ?? `pid ${biggest(h.program).pid}`}) ${why}; it was held back for ${Math.round((now() - Date.parse(h.view.since)) / 1000)} s`);
    if (!stopped) o.onChange?.(slowed());
  };

  const begin = (p: TaskProgram, moved: Moved, bytes: number, ms: number, t: number, is: { io: number; mem: number }) => {
    // The one that moved the most names it (a build's compiler, not the shell it began in), else the biggest.
    const busiest = [...moved.by].sort((a, b) => b[1] - a[1])[0];
    const top: Proc = (busiest?.[1] ? p.procs.find((x) => `${x.pid}:${x.start}` === busiest[0]) : undefined) ?? biggest(p);
    const mi = parseMeminfo(fs.read("/proc/meminfo"));
    const view: SlowedProgram = { cwd: p.cwd, what: top.name, movedB: bytes, perS: Math.round(bytes / (ms / 1000)), since: new Date(t).toISOString(), memTotal: (mi?.totalKb ?? 0) * 1024, ...(p.unit ? { unit: p.unit.split("/").pop()! } : {}) };
    const h: Held = { program: p, row: {}, paused: false, at: t, run: RUN_MS, well: 0, bad: 0, quiet: 0, was: is, late: 0, guard: sys.guard(), moved, view };
    held.set(p.key, h);
    pause(h, t);
    if (!h.paused) {
      held.delete(p.key);
      write();
      h.guard.done();
      return log(`[memory] ${top.name} (${view.unit ?? `pid ${top.pid}`}) keeps Ducter from answering, and it couldn't be paused`);
    }
    const mb = (b: number) => Math.round(b / 2 ** 20);
    const rec: MemRecord = { at: view.since, kind: "slowed", availableMb: Math.round((mi?.availableKb ?? 0) / 1024), totalMb: Math.round((mi?.totalKb ?? 0) / 1024), movedMb: mb(bytes), ...(view.unit ? { unit: view.unit } : {}), top: [{ pid: top.pid, name: top.name, rssMb: Math.round(top.rssKb / 1024), cmd: top.cmd.slice(0, 160) }] };
    log(describe(rec));
    appendRecord(o.dataDir, rec, fs);
    o.onChange?.(slowed());
  };

  /** A held program's turn: when it ends, and how long the next one is. */
  const turn = (key: string, h: Held, t: number, is: { io: number; mem: number }) => {
    const ms = t - h.at;
    if (h.paused) return void (ms >= PAUSE_MS && resume(h, t, is));
    if (ms < RUN_MS) return;
    const s = share(h.was, is, ms);
    const bad = starved(s, h.late);
    if (!bad && ms < h.run) return;
    // Its processes now: a build's are new ones by the second. None left: it finished.
    const p = find().find((x) => x.key === key);
    if (!p) return end(key, "has ended");
    const m = movedBy(fs, p, pageKb);
    const n = movedSince(h.moved, m);
    h.view.movedB += n;
    h.quiet = !bad && n < CAUSE_RATE * (ms / 1000) ? h.quiet + 1 : 0;
    Object.assign(h, { program: p, moved: m });
    // Two turns running it hardly touched the disk: it is past what made it the cause.
    if (h.quiet >= 2) return end(key, "runs as before");
    if (bad) Object.assign(h, { run: RUN_MS, well: 0, bad: h.bad + 1 });
    else if (fine(s, h.late)) {
      if (h.run >= RUN_FREE_MS) return end(key, "runs as before");
      if (++h.well > Math.min(h.bad, 1)) Object.assign(h, { run: h.run * 2, well: 0, bad: Math.max(0, h.bad - 1) });
    }
    pause(h, t);
  };

  const beat = () => {
    if (!cg || stopped) return;
    const t = now();
    const late = last === undefined ? 0 : Math.max(0, t - last - BEAT_MS);
    last = t;
    const is = stalled(fs, cg);
    if (!is) return;
    for (const [key, h] of [...held]) {
      if (!h.paused) h.late = Math.max(h.late, late);
      turn(key, h, t, is);
    }
    if (!windowWas) return void ((windowWas = is), (windowAt = t));
    windowLate = Math.max(windowLate, late);
    const ms = t - windowAt;
    if (ms < WINDOW_MS) return;
    const bad = starved(share(windowWas, is, ms), windowLate);
    windowWas = is;
    windowAt = t;
    windowLate = 0;
    if (!bad) return void (first = undefined);
    const disk = diskTraffic(fs);
    const programs = find().filter((p) => !held.has(p.key));
    const by = new Map(programs.map((p) => [p.key, movedBy(fs, p, pageKb)]));
    const from = first;
    first = { at: t, disk, by };
    if (!from || disk === undefined || from.disk === undefined) return;
    const all = disk - from.disk;
    const took = t - from.at;
    const most = programs.map((p) => ({ p, n: from.by.has(p.key) ? movedSince(from.by.get(p.key), by.get(p.key)!) : 0 })).sort((a, b) => b.n - a.n)[0];
    if (!most || most.n < CAUSE_RATE * (took / 1000) || most.n < all * CAUSE_SHARE) return;
    first = undefined;
    begin(most.p, by.get(most.p.key)!, most.n, took, t, is);
  };

  const every = o.everyMs ?? BEAT_MS;
  if (every > 0) {
    timer = setInterval(() => {
      try {
        beat();
      } catch (err) {
        log(`[memory] ${(err as Error).message}`);
      }
    }, every);
    (timer as { unref?: () => void }).unref?.();
  }
  return {
    beat,
    slowed,
    stop() {
      if (timer) clearInterval(timer);
      stopped = true;
      for (const key of [...held.keys()]) end(key, "is let go: Ducter is stopping");
    },
  };
}

/** Linux only, where control groups, PSI and /proc are. What an earlier run left paused is let go first. */
export function startHomeFirst(o: HomeFirstOptions): HomeFirst | undefined {
  if (process.platform !== "linux" || process.env.NODE_ENV === "test" || !existsSync("/proc/meminfo")) return undefined;
  const n = letGoLeft(o.dataDir, o.role);
  if (n) console.warn(`[memory] let go ${n} program(s) an earlier run had paused`);
  if (process.env.DUCTER_MEMORY_WATCH === "0") return undefined;
  return createHomeFirst(o);
}
