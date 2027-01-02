// D1315: a task's own unit never keeps Ducter from answering on the computer it runs on (Linux).
//
// A build at its unit's memory limit reads its own files back without end, and Ducter's pages wait behind it on the one
// disk. No limit an ordinary user may set helps (design/system.md, "Ducter first"); pausing their own programs does:
//  - every second Ducter looks how late it was, and how much it computed meanwhile. Late without computing is being
//    starved; late while computing is its own work;
//  - only then, and on the spot, it measures whether a task's unit (task-programs.ts) does at least half of all the
//    disks move. Not over a second look: in a real starving the next one may come a minute later (D1315);
//  - a small shell pauses that unit in turns by its own clock, so a Ducter that starves or hangs stretches neither a
//    pause nor a run. Ducter only says "longer", "shorter" and "enough"; silent for a minute or gone, the shell lets go.
// Nothing is ever ended.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SlowedUnit } from "@ducter/protocol/src/internal.ts";
import { appendRecord, describe, parseMeminfo, readProc, realFs, writeWhole, type MemRecord, type WatchFs } from "./memory-watch.ts";
import { pidsIn, taskPlaces, taskUnits, type TaskUnit } from "./task-programs.ts";

const BEAT_MS = 1_000;
/** Starved: a beat came this late, and Ducter's own code ran for less than this share of the time since the last. The kernel's own
 * count of waiting (PSI) is no measure: a process that answered nothing for a minute stood still 8 to 20 % by it. Nor is its system time: fetching its pages back took 20 to 54 % of a starved beat (D1315). */
const STARVED_LATE_MS = 1_000;
const BUSY_SHARE = 0.5;
/** Who moves the disk is measured for this long. */
const SPOT_MS = 500;
/** That holds the loop, so the next time comes no sooner. */
const LOOK_MS = 10_000;
/** Later than this, the computer slept. */
const SLEPT_MS = 120_000;
/** Well again: no later than this. */
const WELL_LATE_MS = 400;
/** The cause: this share of all the disks' traffic, and this much a second. */
const CAUSE_SHARE = 0.5;
const CAUSE_RATE = 10 * 2 ** 20;
/** A pause, in seconds: a server it runs and a link it holds outlast it. Then it runs 1 s, 2, 4, 8, and is free. */
const PAUSE_S = 4;
const LONGEST_S = 8;
/** What couldn't be paused (a full disk) is tried again then. */
const RETRY_MS = 60_000;

// It freezes only what it finds running, and thaws only what it froze: another Ducter's pause, or the person's, is
// waited out. A sleep is waited for in the background, so that a word is heard at once. It says what it is about to
// pause, and what runs again; on any way out (no process left for its sleep) it lets go.
const TURNS = `f=$1 pause=$2 run=1 quiet=0 mine= s= other=
end() { trap '' TERM INT HUP USR1 USR2; trap - EXIT; [ -n "$s" ] && kill "$s"; [ -n "$mine" ] && echo 0 >"$f" && echo runs; exit; }
nap() { sleep "$1" >/dev/null & s=$!; while kill -0 "$s"; do wait "$s"; done; s=; }
trap end TERM INT HUP EXIT
trap 'quiet=0; [ "$run" -lt ${LONGEST_S} ] && run=$((run * 2))' USR1
trap 'quiet=0 run=1' USR2
[ -w "$f" ] || exit 1
echo armed
while [ "$quiet" -lt 60 ] && kill -0 "$PPID"; do
  read -r is <"$f" || exit
  if [ "$is" = 1 ]; then other=1; quiet=$((quiet + 1)); nap 1; continue; fi
  if [ -z "$other" ]; then mine=1; echo paused; echo 1 >"$f" || end; nap "$pause"; echo 0 >"$f" || end; mine=; echo runs; fi
  other=; nap "$run"; quiet=$((quiet + pause + run))
done`;

export type Turns = Record<"longer" | "shorter" | "stop", () => void>;
/** armed: it pauses from now on. over: it has ended, or never began; whether its own pause is still there. */
export function turns(unit: string, armed: () => void, over: (stuck: boolean) => void, pause = PAUSE_S): Turns {
  const p = spawn("/bin/sh", ["-c", TURNS, "sh", freezeOf(unit), String(pause)], { stdio: ["ignore", "pipe", "ignore"], detached: true });
  let mine = false;
  p.stdout.once("data", armed);
  p.stdout.on("data", (d) => (mine = String(d).trimEnd().endsWith("paused")));
  p.once("error", () => over(false));
  // Killed outright, it couldn't let go itself. After its last word: another's pause is not ours to end.
  p.once("close", () => over(mine && !thaw(realFs, unit)));
  p.unref();
  return { longer: () => void p.kill("SIGUSR1"), shorter: () => void p.kill("SIGUSR2"), stop: () => void p.kill("SIGTERM") };
}

const freezeOf = (unit: string) => join(unit, "cgroup.freeze");
const frozen = (fs: WatchFs, unit: string) => fs.read(freezeOf(unit))?.trim() === "1";
/** Lets a unit go: whether it is seen to run again, or is gone. */
const thaw = (fs: WatchFs, unit: string) => (frozen(fs, unit) && fs.write(freezeOf(unit), "0"), !frozen(fs, unit));

export const heldFile = (role: "home" | "worker") => `held-back-${role}.json`;

/** At a start: lets go what was paused when everything of Ducter's was killed at once. What didn't take stays on record. */
export function letGoLeft(dataDir: string, role: "home" | "worker", fs: WatchFs = realFs): string[] {
  const file = join(dataDir, heldFile(role));
  const units = [...(fs.read(file) ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  const left = units.filter((u) => !thaw(fs, u));
  if (left.length < units.length) writeWhole(fs, file, left);
  return left;
}

const count = (text: string | undefined, key: string) => Number(new RegExp(`^${key}:? (\\d+)`, "m").exec(text ?? "")?.[1] ?? 0);
/** What a unit moved so far: each process's bytes and those it cancelled, and the file pages read back (also by what has ended). */
function movedBy(fs: WatchFs, unit: string) {
  const by = new Map(pidsIn(fs, unit).map((pid) => [pid, fs.read(`/proc/${pid}/io`)] as const).map(([pid, io]) => [pid, { n: count(io, "read_bytes") + count(io, "write_bytes"), cancelled: count(io, "cancelled_write_bytes") }]));
  return { by, back: count(fs.read(join(unit, "memory.stat")), "workingset_refault_file") * 4096 };
}
type Moved = ReturnType<typeof movedBy>;
/** Written and deleted again never reached the disk; the one that deletes carries that, so it is taken off the whole. */
function movedSince(a: Moved, b: Moved): number {
  let n = 0;
  for (const [pid, v] of b.by) n += v.n - v.cancelled - (a.by.get(pid)?.n ?? 0) + (a.by.get(pid)?.cancelled ?? 0);
  return Math.max(n, b.back - a.back);
}

export interface HomeFirstOptions {
  dataDir: string;
  role: "home" | "worker";
  onHeld?: (u: SlowedUnit) => void;
  fs?: WatchFs;
  pid?: number;
  uid?: number;
  place?: (cwd: string) => boolean;
  turns?: typeof turns;
  now?: () => number;
  ran?: () => number;
  wait?: (ms: number) => void;
  log?: (line: string) => void;
}

interface Held {
  turns: Turns;
  run: number;
  /** When it was last judged, how late Ducter was since, and what the unit had moved by then. */
  at: number;
  late: number;
  moved: Moved;
  why?: string;
}

export function createHomeFirst(o: HomeFirstOptions) {
  const { fs = realFs, now = Date.now, log = console.warn, pid = process.pid, uid = process.getuid?.() ?? -1, place = taskPlaces(o.dataDir), ran = () => process.cpuUsage().user / 1000, wait = Bun.sleepSync } = o;
  const file = join(o.dataDir, heldFile(o.role));
  let left = letGoLeft(o.dataDir, o.role, fs);
  const held = new Map<string, Held>();
  const retry = new Map<string, number>();
  let last: number | undefined;
  let ranBy = ran();
  let lookFrom = 0;
  const disk = () => ((v) => (count(v, "pgpgin") + count(v, "pgpgout")) * 1024)(fs.read("/proc/vmstat"));
  const record = () => writeWhole(fs, file, [...left, ...held.keys()]);

  const hold = (u: TaskUnit, moved: Moved, bytes: number, ms: number, t: number) => {
    const name = u.unit.split("/").pop()!;
    const couldnt = () => {
      if (!retry.has(u.unit)) log(`[memory] ${name} keeps Ducter from answering, and it couldn't be paused (is the disk full?)`);
      retry.set(u.unit, t + RETRY_MS);
    };
    // On record before it is paused.
    if (!writeWhole(fs, file, [...left, ...held.keys(), u.unit])) return couldnt();
    let armed = false;
    const h: Held = {
      run: 1, at: t, late: 0, moved,
      turns: (o.turns ?? turns)(
        u.unit,
        () => {
          armed = true;
          const busiest = [...moved.by].sort((a, b) => b[1].n - a[1].n)[0]?.[0];
          const top = busiest === undefined ? undefined : readProc(fs, busiest);
          const mi = parseMeminfo(fs.read("/proc/meminfo"));
          const mb = (b: number) => Math.round(b / 2 ** 20);
          const rec: MemRecord = { at: new Date(t).toISOString(), kind: "starved", availableMb: mb((mi?.availableKb ?? 0) * 1024), totalMb: mb((mi?.totalKb ?? 0) * 1024), movedMb: mb(bytes), unit: name, top: top ? [{ pid: top.pid, name: top.name, rssMb: mb(top.rssKb * 1024), cmd: top.cmd.slice(0, 160) }] : [] };
          log(describe(rec));
          appendRecord(o.dataDir, rec, fs);
          o.onHeld?.({ cwd: u.cwd, unit: name, what: top?.name ?? name, perS: Math.round(bytes / (ms / 1000)) });
        },
        (stuck) => {
          if (!held.delete(u.unit)) return;
          if (stuck) left.push(u.unit);
          record();
          if (!armed) return couldnt();
          log(`[memory] ${name} ${h.why ?? "was let go by itself"}; it was held back for ${Math.round((now() - t) / 1000)} s`);
        },
      ),
    };
    held.set(u.unit, h);
  };

  /** After each whole turn. */
  const judge = (unit: string, h: Held, t: number) => {
    const ms = t - h.at;
    if (h.why || ms < (2 * PAUSE_S + h.run) * 1000) return;
    const moved = movedBy(fs, unit);
    const well = h.late < WELL_LATE_MS;
    if (!moved.by.size) h.why = "has ended";
    else if (movedSince(h.moved, moved) < CAUSE_RATE * h.run) h.why = "hardly uses the disk any more";
    else if (well && h.run >= LONGEST_S) h.why = "runs as before";
    if (h.why) return h.turns.stop();
    h.run = well ? h.run * 2 : 1;
    well ? h.turns.longer() : h.turns.shorter();
    Object.assign(h, { at: t, late: 0, moved });
  };

  const beat = () => {
    const t = now();
    const ms = t - (last ?? t - BEAT_MS);
    const late = Math.max(0, ms - BEAT_MS);
    const computed = ran() - ranBy;
    last = t;
    ranBy += computed;
    const still = left.filter((u) => !thaw(fs, u));
    if (still.length < left.length) (left = still), record();
    if (late > SLEPT_MS) return;
    for (const [unit, h] of [...held]) (h.late = Math.max(h.late, late)), judge(unit, h, t);
    if (late < STARVED_LATE_MS || t < lookFrom || computed > ms * BUSY_SHARE) return;
    const units = taskUnits({ fs, dataDir: o.dataDir, pid, uid, place }).filter((u) => !held.has(u.unit) && t >= (retry.get(u.unit) ?? 0));
    if (!units.length) return;
    const look = () => ({ at: now(), disk: disk(), by: units.map((u) => movedBy(fs, u.unit)) });
    const a = look();
    wait(SPOT_MS);
    const b = look();
    last = b.at;
    lookFrom = b.at + LOOK_MS;
    const most = units.map((u, i) => ({ u, moved: b.by[i]!, n: movedSince(a.by[i]!, b.by[i]!) })).sort((x, y) => y.n - x.n)[0]!;
    if (most.n >= (CAUSE_RATE * (b.at - a.at)) / 1000 && most.n >= (b.disk - a.disk) * CAUSE_SHARE) hold(most.u, most.moved, most.n, b.at - a.at, b.at);
  };
  return { beat, held: () => [...held.keys()], stop: () => held.forEach((h) => ((h.why ??= "is let go: Ducter is stopping"), h.turns.stop())) };
}

/** Linux only, where control groups are. Returns what lets everything go. */
export function startHomeFirst(o: HomeFirstOptions): () => void {
  if (process.platform !== "linux" || process.env.NODE_ENV === "test" || !existsSync("/proc/meminfo")) return () => {};
  if (process.env.DUCTER_MEMORY_WATCH === "0") return void letGoLeft(o.dataDir, o.role), () => {};
  const h = createHomeFirst(o);
  const timer = setInterval(() => {
    try {
      h.beat();
    } catch (err) {
      console.warn(`[memory] ${(err as Error).message}`);
    }
  }, BEAT_MS);
  timer.unref();
  const stop = () => (clearInterval(timer), h.stop());
  process.on("exit", stop);
  return stop;
}

/** What the task hears, once on each computer. */
export const slowedNote = (u: SlowedUnit): string =>
  `From Ducter, about where you work: ${u.what} in your unit ${u.unit} reads and writes the disk so hard, ${(u.perS * 60 / 2 ** 30).toFixed(1)} GB a minute, that Ducter on this computer could no longer answer. ` +
  "Ducter now pauses the unit a few seconds at a time, so it goes on, much slower, and nothing of it is lost; that ends by itself once there is room. Tests with a time limit may fail because of the pauses. " +
  "A program that reads this much usually has too little memory and reads the same files again and again: then make it smaller (fewer jobs at once, one part at a time), or say in your report that it needs a computer with more memory. This needs no reply and no mention to the user.";
