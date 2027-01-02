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
//  - that program, when it is a unit of its own, is paused (cgroup.freeze) and let go in turns. A turn that leaves
//    Ducter well makes the next one longer, until it runs as it did; a turn that doesn't makes it short again.
//    Nothing is ever ended. A command under an agent is only named: it may be a tool link of the agent's.
// What is paused is on disk before it is paused, so a start after a crash lets it go; and a small shell on the
// other end of a pipe lets it go when this process is gone, or has said nothing for longer than a pause.
import { spawn } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SlowedProgram } from "@ducter/protocol/src/internal.ts";
import { appendRecord, cgroupDir, describe, parseMeminfo, realFs, type MemRecord, type Proc, type WatchFs } from "./memory-watch.ts";
import { taskPrograms, type FindOptions, type TaskProgram } from "./task-programs.ts";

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

/** The shell lets it go by itself this long after a pause began: Ducter hangs. */
export const GUARD_MS = PAUSE_MS + 4_000;
/** What couldn't be paused (a full disk) is tried again after this. */
export const RETRY_MS = 60_000;

export const heldFile = (role: "home" | "worker") => `held-back-${role}.json`;
const freezeOf = (unit: string) => join(unit, "cgroup.freeze");

/** Outlives this process; each unit held has one. */
export interface Guard {
  pausing(): void;
  running(): void;
  done(): void;
}

// A read has no timeout in a plain sh, so each pause starts a sleeper, and the next word ends it.
const GUARD = `trap '' TERM HUP INT
w=
off() { [ -n "$w" ] && { kill -9 "$w"; wait "$w"; }; w=; }
while read -r l; do off; [ "$l" = pausing ] && { (sleep "$2"; echo 0 > "$1") & w=$!; }; done
off; echo 0 > "$1"`;

export function guard(unit: string, seconds = GUARD_MS / 1000): Guard {
  const p = spawn("/bin/sh", ["-c", GUARD, "sh", freezeOf(unit), String(seconds)], { stdio: ["pipe", "ignore", "ignore"], detached: true });
  p.on("error", () => {});
  p.stdin.on("error", () => {});
  p.unref();
  (p.stdin as unknown as { unref?: () => void }).unref?.();
  return { pausing: () => void p.stdin.write("pausing\n"), running: () => void p.stdin.write("running\n"), done: () => void p.stdin.end() };
}

const frozen = (fs: WatchFs, unit: string) => fs.read(freezeOf(unit))?.trim() === "1";

/** Lets a unit go: whether it is seen to run again (or is gone). */
function thaw(fs: WatchFs, unit: string): boolean {
  if (frozen(fs, unit)) fs.write(freezeOf(unit), "0");
  return !frozen(fs, unit);
}

function save(fs: WatchFs, file: string, units: string[]): boolean {
  const text = JSON.stringify(units);
  if (fs !== realFs) return fs.write(file, text);
  try {
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

/** At a start: lets go what an earlier process left paused. What didn't take stays on record, and is returned. */
export function letGoLeft(dataDir: string, role: "home" | "worker", fs: WatchFs = realFs): string[] {
  const file = join(dataDir, heldFile(role));
  let units: string[] = [];
  try {
    const j = JSON.parse(fs.read(file) ?? "[]");
    if (Array.isArray(j)) units = j.filter((u) => typeof u === "string");
  } catch {}
  const left = units.filter((u) => !thaw(fs, u));
  if (left.length < units.length) save(fs, file, left);
  return left;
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
const movedBy = (fs: WatchFs, p: TaskProgram): Moved => {
  const by = new Map<string, number>();
  for (const x of p.procs) {
    const io = fs.read(`/proc/${x.pid}/io`);
    const of = (k: string) => Number(new RegExp(`^${k}: (\\d+)`, "m").exec(io ?? "")?.[1] ?? 0);
    // What was written and deleted before it reached the disk never moved.
    by.set(`${x.pid}:${x.start}`, of("read_bytes") + Math.max(0, of("write_bytes") - of("cancelled_write_bytes")));
  }
  const back = p.unit ? Number(/^workingset_refault_file (\d+)/m.exec(fs.read(join(p.unit, "memory.stat")) ?? "")?.[1] ?? 0) * 4096 : 0;
  return { by, back };
};
/** A process that wasn't there at the first look began since: all it moved counts. */
const movedSince = (a: Moved | undefined, b: Moved): number => {
  let n = 0;
  for (const [k, v] of b.by) n += Math.max(0, v - (a?.by.get(k) ?? 0));
  return a ? Math.max(n, b.back - a.back) : 0;
};

export interface HomeFirstOptions extends FindOptions {
  guard?: (unit: string) => Guard;
  now?: () => number;
  log?: (line: string) => void;
  /** A task's program keeps Ducter from answering: with its unit when it is held back, without when it is only named. */
  onFound?: (p: SlowedProgram) => void;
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
  unit: string;
  paused: boolean;
  /** When this turn (or pause) began, and where the counters stood. */
  at: number;
  run: number;
  was: { io: number; mem: number };
  late: number;
  guard: Guard;
  moved: Moved;
  view: SlowedProgram;
}

export function createHomeFirst(o: HomeFirstOptions): HomeFirst {
  const fs = o.fs ?? realFs;
  const now = o.now ?? Date.now;
  const log = o.log ?? ((l: string) => console.warn(l));
  const cg = cgroupDir(fs.read("/proc/self/cgroup"));
  const file = join(o.dataDir, heldFile(o.role));
  const held = new Map<string, Held>();
  /** Not to be looked at again before this: a command already named, a unit that couldn't be paused. */
  const until = new Map<string, number>();
  /** Still paused from an earlier run, or since its turn was over. */
  let left = letGoLeft(o.dataDir, o.role, fs);
  let last: number | undefined;
  let windowAt = 0;
  let windowWas: { io: number; mem: number } | undefined;
  let windowLate = 0;
  /** Since the first starved window: who had moved what by then. */
  let first: { at: number; disk: number | undefined; by: Map<string, Moved> } | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const share = (was: { io: number; mem: number }, is: { io: number; mem: number }, ms: number) => (ms > 0 ? Math.max(is.io - was.io, is.mem - was.mem) / 1000 / ms : 0);
  const starved = (s: number, late: number) => s >= STARVED_SHARE && late >= STARVED_LATE_MS;
  const fine = (s: number, late: number) => s < WELL_SHARE && late < WELL_LATE_MS;
  const slowed = () => [...held.values()].map((h) => ({ ...h.view }));
  const record = () => [...left, ...[...held.values()].map((h) => h.unit)];

  const pause = (h: Held, t: number) => {
    if (frozen(fs, h.unit)) return; // somebody else's pause isn't ours to end
    h.guard.pausing();
    h.paused = fs.write(freezeOf(h.unit), "1");
    h.at = t;
  };
  const resume = (h: Held, t: number, is: { io: number; mem: number }) => {
    if (!thaw(fs, h.unit)) return; // the next beat tries again
    h.guard.running();
    Object.assign(h, { paused: false, at: t, was: is, late: 0 });
  };
  const end = (key: string, why: string) => {
    const h = held.get(key)!;
    if (!thaw(fs, h.unit)) left.push(h.unit);
    held.delete(key);
    save(fs, file, record());
    h.guard.done();
    log(`[memory] ${h.view.what} (${h.view.unit}) ${why}; it was held back for ${Math.round((now() - Date.parse(h.view.since)) / 1000)} s`);
  };

  const begin = (p: TaskProgram, moved: Moved, bytes: number, ms: number, t: number, is: { io: number; mem: number }) => {
    // The one that moved the most names it (a build's compiler, not the shell it began in), else the biggest.
    const did = (x: Proc) => moved.by.get(`${x.pid}:${x.start}`) ?? 0;
    const top = [...p.procs].sort((a, b) => did(b) - did(a) || b.rssKb - a.rssKb)[0]!;
    const mi = parseMeminfo(fs.read("/proc/meminfo"));
    const view: SlowedProgram = { cwd: p.cwd, what: top.name, perS: Math.round(bytes / (ms / 1000)), since: new Date(t).toISOString(), memTotal: (mi?.totalKb ?? 0) * 1024, ...(p.unit ? { unit: p.unit.split("/").pop()! } : {}) };
    if (!p.unit) until.set(p.key, Infinity);
    else {
      // On disk, and with the shell, before it stops: no way this process ends leaves it paused.
      const kept = save(fs, file, [...record(), p.unit]);
      const h: Held | undefined = kept ? { unit: p.unit, paused: false, at: t, run: RUN_MS, was: is, late: 0, moved, view, guard: (o.guard ?? guard)(p.unit) } : undefined;
      if (h) pause(h, t);
      if (!h?.paused) {
        if (h) save(fs, file, record()), h.guard.done();
        if (!until.has(p.key)) log(`[memory] ${top.name} (${view.unit}) keeps Ducter from answering, and it couldn't be paused (is the disk full?)`);
        return void until.set(p.key, t + RETRY_MS);
      }
      held.set(p.key, h);
    }
    const mb = (b: number) => Math.round(b / 2 ** 20);
    const rec: MemRecord = { at: view.since, kind: "starved", availableMb: Math.round((mi?.availableKb ?? 0) / 1024), totalMb: Math.round((mi?.totalKb ?? 0) / 1024), movedMb: mb(bytes), ...(view.unit ? { unit: view.unit } : {}), top: [{ pid: top.pid, name: top.name, rssMb: Math.round(top.rssKb / 1024), cmd: top.cmd.slice(0, 160) }] };
    log(describe(rec));
    appendRecord(o.dataDir, rec, fs);
    o.onFound?.({ ...view });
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
    const p = taskPrograms(o).find((x) => x.key === key);
    if (!p) return end(key, "has ended");
    const m = movedBy(fs, p);
    const quiet = movedSince(h.moved, m) < CAUSE_RATE * (ms / 1000);
    h.moved = m;
    // It hardly touched the disk any more, or had its longest turn and Ducter stayed well: no longer the cause.
    if (quiet || (h.run >= RUN_FREE_MS && fine(s, h.late))) return end(key, "runs as before");
    if (bad) h.run = RUN_MS;
    else if (fine(s, h.late)) h.run *= 2;
    pause(h, t);
  };

  const beat = () => {
    if (!cg) return;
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
    if (left.length) (left = left.filter((u) => !thaw(fs, u))), save(fs, file, record());
    const bad = starved(share(windowWas, is, ms), windowLate);
    windowWas = is;
    windowAt = t;
    windowLate = 0;
    if (!bad) return void (first = undefined);
    const disk = diskTraffic(fs);
    const programs = taskPrograms(o).filter((p) => !held.has(p.key));
    const by = new Map(programs.map((p) => [p.key, movedBy(fs, p)]));
    const from = first;
    first = { at: t, disk, by };
    if (!from || disk === undefined || from.disk === undefined) return;
    const all = disk - from.disk;
    const took = t - from.at;
    const most = programs.map((p) => ({ p, n: from.by.has(p.key) ? movedSince(from.by.get(p.key), by.get(p.key)!) : 0 })).sort((a, b) => b.n - a.n)[0];
    if (!most || most.n < CAUSE_RATE * (took / 1000) || most.n < all * CAUSE_SHARE || t < (until.get(most.p.key) ?? 0)) return;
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
      for (const key of [...held.keys()]) end(key, "is let go: Ducter is stopping");
    },
  };
}

/** Linux only, where control groups, PSI and /proc are. What an earlier run left paused is let go first. */
export function startHomeFirst(o: HomeFirstOptions): HomeFirst | undefined {
  if (process.platform !== "linux" || process.env.NODE_ENV === "test" || !existsSync("/proc/meminfo")) return undefined;
  if (process.env.DUCTER_MEMORY_WATCH === "0") return void letGoLeft(o.dataDir, o.role);
  return createHomeFirst(o);
}
