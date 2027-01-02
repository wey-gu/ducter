// D1315: which programs on this computer Ducter's tasks started, also outside Ducter's own process tree
// (a build a task put in a unit of its own with `systemd-run --user`). Read from the world as it is:
// whose process it is, which control group it lives in, and the folder it works in. Never by a name.
//
// A program is a task's when it works in a place Ducter gave a task (a scratch folder, a worktree Ducter made)
// and it is either a command under Ducter or its sessions' process (holder.ts), or a unit made on the fly with
// systemd-run that began there. Anything else is the person's: what shares a control group with Ducter, an app
// their desktop started as a unit, anything with a terminal or in a login session. systemd doesn't say who asked
// for a unit, so the folder is the evidence; in doubt it is theirs.
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { worktreesRootOf } from "@ducter/protocol/src/ducter-folder.ts";
import { allProcs, cgroupDir, descendants, realFs, type Proc, type WatchFs } from "./memory-watch.ts";

/** One thing a task runs: a unit of its own, or a command its agent started (a process group). Only a unit is ever
 * paused: a command can't be told from a tool link the agent started in a group of its own (Codex does that). */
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
function holderPids(fs: WatchFs, dataDir: string, role: "home" | "worker"): number[] {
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

/** The file systemd keeps of a unit made on the fly. An app of the person's desktop (KDE, D-Bus) is one too, and theirs. */
function madeOnTheFly(fs: WatchFs, dir: string, uid: number): string | undefined {
  const leaf = basename(dir);
  if (!leaf.endsWith(".service") || /^(app|dbus)-/.test(leaf)) return undefined;
  const at = dir.includes(`/user@${uid}.service/`) ? `/run/user/${uid}/systemd/transient/${leaf}` : uid === 0 && dir.includes("/system.slice/") ? `/run/systemd/transient/${leaf}` : undefined;
  return at && fs.read(at);
}

export interface FindOptions {
  dataDir: string;
  /** Whose tasks: the home's, or the worker's in this folder. */
  role: "home" | "worker";
  pid?: number;
  fs?: WatchFs;
  place?: (cwd: string) => boolean;
  uid?: number;
}

export function taskPrograms(o: FindOptions, all?: Proc[]): TaskProgram[] {
  const fs = o.fs ?? realFs;
  if (!fs.link) return [];
  all ??= allProcs(fs);
  const place = o.place ?? taskPlaces(o.dataDir);
  const uid = o.uid ?? process.getuid?.() ?? -1;
  const link = (path: string) => fs.link!(path)?.replace(/ \(deleted\)$/, "");
  // Ducter itself and its sessions' processes: never a task's program, nor is what they started directly (an agent).
  const roots = new Set([o.pid ?? process.pid, ...holderPids(fs, o.dataDir, o.role)]);
  const others = holderPids(fs, o.dataDir, o.role === "home" ? "worker" : "home");
  const byPid = new Map(all.map((p) => [p.pid, p]));
  const tree = new Set([...roots].flatMap((r) => descendants(fs, r, undefined, all).map((p) => p.pid)));
  const me = link("/proc/self/exe");
  const ducter = (pid: number) => roots.has(pid) || others.includes(pid) || (!!me && link(`/proc/${pid}/exe`) === me);
  const inPlace = (p: Proc): string | undefined => {
    const cwd = link(`/proc/${p.pid}/cwd`);
    return cwd && place(cwd) ? cwd : undefined;
  };
  // What shares a process group with an agent is the agent and its tool links.
  const agents = new Set(all.filter((p) => roots.has(p.pid) || roots.has(p.ppid)).map((p) => p.pgrp));
  const groups = new Map<number, TaskProgram>();
  const units = new Map<string, string>(); // control group → the folder that made us look
  for (const p of all) {
    const cwd = inPlace(p);
    if (!cwd) continue;
    if (!tree.has(p.pid)) {
      const c = cgroupDir(fs.read(`/proc/${p.pid}/cgroup`));
      if (c && !units.has(c)) units.set(c, cwd);
    } else if (p.pgrp !== undefined && !agents.has(p.pgrp)) {
      const g = groups.get(p.pgrp) ?? { key: `group:${p.pgrp}:${byPid.get(p.pgrp)?.start ?? ""}`, procs: [], cwd };
      g.procs.push(p);
      groups.set(p.pgrp, g);
    }
  }
  const out = [...groups.values()];
  // systemd starts a unit's first process itself: one that came from anybody else isn't what a task made.
  const bySystemd = (p: Proc) => p.ppid === 1 || tree.has(p.pid) || /\/init\.scope$/.test(fs.read(`/proc/${p.ppid}/cgroup`)?.trim() ?? "");
  for (const [unit, cwd] of units) {
    const file = madeOnTheFly(fs, unit, uid);
    if (file === undefined) continue;
    const procs = (fs.read(join(unit, "cgroup.procs")) ?? "").split("\n").map((x) => byPid.get(Number(x))).filter((p): p is Proc => !!p);
    if (!procs.length || procs.some((p) => p.tty !== 0 || ducter(p.pid))) continue;
    const first = procs.filter((p) => !procs.some((x) => x.pid === p.ppid));
    const given = /^WorkingDirectory=(.+)$/m.exec(file)?.[1]?.trim();
    const began = given && place(given) ? given : undefined;
    if (!first.every((p) => bySystemd(p) && (began || inPlace(p)))) continue;
    out.push({ key: `unit:${unit}`, unit, procs, cwd: began ?? cwd });
  }
  return out;
}

/** For the memory watch: the processes of the tasks' own units (what runs under Ducter it sees itself). */
export const unitProcs = (o: FindOptions) => (all: Proc[]) => taskPrograms(o, all).flatMap((p) => (p.unit ? p.procs : []));
