// D1315: which programs on this computer Ducter's tasks started, also outside Ducter's own process tree
// (a build a task put in a unit of its own with `systemd-run --user`). Read from the world as it is:
// whose process it is, which control group it lives in, and the folder it works in. Never by a name.
//
// A program is a task's when it works in a place Ducter gave a task (a scratch folder, a worktree Ducter made)
// and one of these is so:
//  - it is under Ducter or its sessions' process (holder.ts), or left behind in their control group;
//  - it is a unit made on the fly (systemd-run), with no terminal, whose first processes work there.
// Anything else is the person's: a shell or an editor they opened in a task's folder has a terminal, a
// login session or an app's unit of its own. In doubt it is theirs, and nothing here touches it.
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { worktreesRootOf } from "@ducter/protocol/src/ducter-folder.ts";
import { allProcs, cgroupDir, descendants, realFs, type Proc, type WatchFs } from "./memory-watch.ts";

/** One thing a task runs: a unit of its own, or a command its agent started (a process group). */
export interface TaskProgram {
  key: string;
  /** Its control group's folder, when it has a unit of its own: it is paused and let go as one. */
  unit?: string;
  procs: Proc[];
  /** The folder it works in, inside a task's place. */
  cwd: string;
}

/** Whether a folder is inside a place Ducter made for a task here. */
export function taskPlaces(dataDir: string, rootOf: (cwd: string, dataDir: string) => string | undefined = worktreesRootOf): (cwd: string) => boolean {
  let real = dataDir;
  try {
    real = realpathSync(dataDir);
  } catch {}
  const scratch = [...new Set([dataDir, real])].map((d) => `${join(d, "scratch")}/`);
  return (cwd) => scratch.some((s) => cwd.startsWith(s) && cwd.length > s.length) || [...new Set([dataDir, real])].some((d) => rootOf(cwd, d) !== undefined);
}

/** The processes Ducter's sessions live in here: `holders*`/<name>/holder.json says each one's pid. */
export function holderPids(fs: WatchFs, dataDir: string, role: "home" | "worker"): number[] {
  const root = join(dataDir, role === "home" ? "holders-home" : "holders");
  return fs.list(root).flatMap((d) => {
    try {
      const pid = (JSON.parse(fs.read(join(root, d, "holder.json")) ?? "{}") as { pid?: unknown }).pid;
      return typeof pid === "number" && pid > 1 ? [pid] : [];
    } catch {
      return [];
    }
  });
}

/** The folder systemd keeps the files of units made on the fly in, and the unit's own file there. */
function madeOnTheFly(fs: WatchFs, dir: string, uid: number): string | undefined {
  const leaf = basename(dir);
  if (!leaf.endsWith(".service")) return undefined;
  const at = dir.includes(`/user@${uid}.service/`) ? `/run/user/${uid}/systemd/transient/${leaf}` : uid === 0 && dir.includes("/system.slice/") ? `/run/systemd/transient/${leaf}` : undefined;
  return at && fs.read(at);
}

export interface FindOptions {
  fs: WatchFs;
  /** Ducter itself and its sessions' processes: never a task's program, nor is what they started directly (an agent). */
  roots: number[];
  place: (cwd: string) => boolean;
  uid?: number;
  pageKb?: number;
  all?: Proc[];
}

export function taskPrograms(o: FindOptions): TaskProgram[] {
  const { fs } = o;
  if (!fs.link) return [];
  const uid = o.uid ?? process.getuid?.() ?? -1;
  const all = o.all ?? allProcs(fs, o.pageKb);
  const roots = new Set(o.roots);
  const cg = (pid: number) => cgroupDir(fs.read(`/proc/${pid}/cgroup`));
  const places = new Map<string, boolean>();
  const inPlace = (pid: number): string | undefined => {
    const cwd = fs.link!(`/proc/${pid}/cwd`)?.replace(/ \(deleted\)$/, "");
    if (!cwd) return undefined;
    if (!places.has(cwd)) places.set(cwd, o.place(cwd));
    return places.get(cwd) ? cwd : undefined;
  };
  const byPid = new Map(all.map((p) => [p.pid, p]));
  const tree = new Set([...roots].flatMap((r) => descendants(fs, r, o.pageKb, all).map((p) => p.pid)));
  // Their control groups, where what a finished command left running still is. A login session is a person's too.
  const homes = new Set([...roots].map(cg).filter((c): c is string => !!c && !/^session-/.test(basename(c))));
  // What shares a process group with an agent is the agent and its tool links: never a program to hold.
  const agents = new Set(all.filter((p) => roots.has(p.pid) || roots.has(p.ppid)).map((p) => p.pgrp));
  const groups = new Map<number, TaskProgram>();
  const units = new Map<string, string>(); // control group → the folder that made us look
  for (const p of all) {
    if (roots.has(p.pid) || roots.has(p.ppid)) continue;
    const cwd = inPlace(p.pid);
    if (!cwd) continue;
    const mine = tree.has(p.pid);
    const c = mine ? undefined : cg(p.pid);
    if (mine || (c && homes.has(c) && p.tty === 0)) {
      if (p.pgrp === undefined || agents.has(p.pgrp)) continue;
      const g = groups.get(p.pgrp) ?? { key: `group:${p.pgrp}:${byPid.get(p.pgrp)?.start ?? ""}`, procs: [], cwd };
      g.procs.push(p);
      groups.set(p.pgrp, g);
    } else if (c && !homes.has(c)) units.set(c, units.get(c) ?? cwd);
  }
  const out = [...groups.values()];
  for (const [unit, cwd] of units) {
    const file = madeOnTheFly(fs, unit, uid);
    if (file === undefined) continue;
    const procs = (fs.read(join(unit, "cgroup.procs")) ?? "").split("\n").map((x) => byPid.get(Number(x))).filter((p): p is Proc => !!p);
    if (!procs.length || procs.some((p) => p.tty !== 0 || roots.has(p.pid))) continue;
    const pids = new Set(procs.map((p) => p.pid));
    const first = procs.filter((p) => !pids.has(p.ppid));
    const given = /^WorkingDirectory=(.+)$/m.exec(file)?.[1]?.trim();
    if (!(given && o.place(given)) && !first.every((p) => inPlace(p.pid))) continue;
    out.push({ key: `unit:${unit}`, unit, procs, cwd: given && o.place(given) ? given : cwd });
  }
  return out;
}

/** For the memory watch: the tasks' processes among all, wherever they run. */
export function outsidePrograms(dataDir: string, roots: () => number[], fs: WatchFs = realFs): (all: Proc[]) => Proc[] {
  const place = taskPlaces(dataDir);
  return (all) => taskPrograms({ fs, roots: roots(), place, all }).flatMap((p) => p.procs);
}

/** What to call it: its biggest process. */
export const biggest = (p: TaskProgram): Proc => [...p.procs].sort((a, b) => b.rssKb - a.rssKb)[0]!;
