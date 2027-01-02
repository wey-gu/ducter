// D1315: which systemd units on this computer are a task's (a build it put in one with `systemd-run`), read from
// the world: who started it, what runs in it, where. Never by a command's name; in doubt it is the person's.
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { worktreesRootOf } from "@ducter/protocol/src/ducter-folder.ts";
import { cgroupDir, descendants, readProc, type WatchFs } from "./memory-watch.ts";

export interface TaskUnit {
  /** Its control group's folder. */
  unit: string;
  /** The folder it works in, inside a task's place. */
  cwd: string;
}

/** Whether a folder is inside a place Ducter made for a task here: a scratch folder, a worktree. */
export function taskPlaces(dataDir: string, rootOf = worktreesRootOf): (cwd: string) => boolean {
  const dirs = new Set([dataDir]);
  try {
    dirs.add(realpathSync(dataDir));
  } catch {}
  return (cwd) => [...dirs].some((d) => (cwd.startsWith(`${d}/scratch/`) && cwd.length > d.length + 9) || rootOf(cwd, d) !== undefined);
}

/** The processes the sessions of a home and of a worker live in here (holder.ts). */
const holderPids = (fs: WatchFs, dataDir: string): number[] =>
  ["holders-home", "holders"].flatMap((h) => fs.list(join(dataDir, h)).map((d) => Number(/"pid":\s*(\d+)/.exec(fs.read(join(dataDir, h, d, "holder.json")) ?? "")?.[1]))).filter((pid) => pid > 1);

export const pidsIn = (fs: WatchFs, unit: string): number[] => (fs.read(join(unit, "cgroup.procs")) ?? "").split("\n").map(Number).filter((n) => n > 0);

export function taskUnits(o: { fs: WatchFs; dataDir: string; pid: number; uid: number; place: (cwd: string) => boolean }): TaskUnit[] {
  const { fs, uid } = o;
  const link = (pid: number | string, what: string) => fs.link?.(`/proc/${pid}/${what}`)?.replace(/ \(deleted\)$/, "");
  const roots = new Set([o.pid, ...holderPids(fs, o.dataDir)]);
  const under = new Map([...roots].flatMap((r) => descendants(fs, r).map((p) => [p.pid, p] as const)));
  const me = link("self", "exe");
  // Ducter, its sessions' processes, and what those started directly: an agent.
  const ours = (pid: number, ppid: number) => roots.has(pid) || roots.has(ppid) || (!!me && link(pid, "exe") === me);
  const out = new Map<string, TaskUnit | undefined>();
  for (const d of fs.list("/proc")) {
    const cwd = /^\d+$/.test(d) ? link(d, "cwd") : undefined;
    const unit = cwd && o.place(cwd) ? cgroupDir(fs.read(`/proc/${d}/cgroup`)) : undefined;
    if (!unit || out.has(unit)) continue;
    out.set(unit, undefined);
    const leaf = basename(unit);
    // systemd keeps a file of each unit made on the fly. A desktop makes its apps' so, too: theirs.
    const at = unit.includes(`/user@${uid}.service/`) ? `/run/user/${uid}` : uid === 0 && unit.includes("/system.slice/") ? "/run" : undefined;
    const file = at && !/^(app|dbus)-/.test(leaf) ? fs.read(`${at}/systemd/transient/${leaf}`) : undefined;
    if (file === undefined) continue;
    const pids = pidsIn(fs, unit);
    const procs = pids.map((pid) => readProc(fs, pid)).filter((p) => !!p);
    if (!procs.length || procs.some((p) => p.tty || ours(p.pid, p.ppid))) continue;
    const given = /^WorkingDirectory=(.+)$/m.exec(file)?.[1]?.trim();
    const began = given && o.place(given);
    const first = procs.filter((p) => !pids.includes(p.ppid));
    // A service is systemd's own child, and began in the task's folder; a scope is still under the task's agent.
    const bySystemd = (ppid: number) => ppid === 1 || /\/init\.scope$/.test(fs.read(`/proc/${ppid}/cgroup`)?.trim() ?? "");
    const its = leaf.endsWith(".scope") ? first.every((p) => under.has(p.pid)) : leaf.endsWith(".service") && first.every((p) => bySystemd(p.ppid) && (began || o.place(link(p.pid, "cwd") ?? "")));
    if (its) out.set(unit, { unit, cwd: began ? given : cwd! });
  }
  return [...out.values()].filter((u) => !!u);
}
