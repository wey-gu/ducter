// D1315: a task's program never makes Ducter itself unreachable. A fake /proc and cgroup shaped like a
// small server's (8 GB, no swap) with a build in a unit of its own, a fake clock, nothing real touched.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHomeFirst, heldFile, letGoLeft, turns } from "../src/home-first.ts";
import { readRecords, type WatchFs } from "../src/memory-watch.ts";
import type { SlowedUnit } from "@ducter/protocol/src/internal.ts";
import { taskPlaces, taskUnits } from "../src/task-programs.ts";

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
  const procs = new Map<number, { unit: string; io: number }>();
  const disk = { in: 0 };
  let ran = 0;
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
    read: (p) => (p === "/proc/vmstat" ? `pgpgin ${disk.in}\npgpgout 0\n` : files.get(p)),
    write: (p, s) => (order.push(`${p.split("/").pop()}=${s.length > 3 ? "…" : s}`), files.set(p, s), true),
    list: (d) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${d}/`)).map((k) => k.slice(d.length + 1).split("/")[0]!))],
    link: (p) => links.get(p),
  };
  const clock = { t: Date.parse("2027-01-02T09:00:00Z") };
  /** The shell as it acts, by this clock: armed at once, 4 s paused, then a run. */
  const shells: { unit: string; run: number; said: string[]; at: number; over?: () => void; gone: () => void }[] = [];
  const shell: typeof turns = (unit, armed, over) => {
    const s = { unit, run: 1, said: [] as string[], at: clock.t, over: () => void ((s.over = undefined as never), put(`${unit}/cgroup.freeze`, "0\n"), over(false)), gone: () => void ((s.over = undefined as never), over(true)) };
    order.push("shell");
    shells.push(s);
    put(`${unit}/cgroup.freeze`, "1\n");
    armed();
    return { longer: () => void (s.said.push("longer"), (s.run *= 2)), shorter: () => void (s.said.push("shorter"), (s.run = 1)), stop: () => s.over?.() };
  };
  const turn = () => shells.filter((s) => s.over).forEach((s) => put(`${s.unit}/cgroup.freeze`, (clock.t - s.at) % (4000 + s.run * 1000) < 4000 ? "1\n" : "0\n"));
  /** A short wait inside one look, and what happens meanwhile. */
  const during = { fn: () => {} };
  const wait = (ms: number) => void ((clock.t += ms), during.fn());
  return { during, wait, files, links, fs, shell, shells, turn, order, proc, moves, gone, transient, clock, put, compute: (ms: number) => void (ran += ms), ran: () => ran, frozen: (u = UNIT) => files.get(`${CG}${u}/cgroup.freeze`)?.trim() === "1" };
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
  const found: SlowedUnit[] = [];
  const h = createHomeFirst({ dataDir: "/h/.ducter", role: "home", fs: m.fs, turns: m.shell, ran: m.ran, wait: m.wait, pid: 100, uid: UID, now: () => m.clock.t, place, log: (l) => lines.push(l), onHeld: (p) => found.push(p) });
  /** One beat: starved (4 s late, hardly computing) or well; `mb`: what the build moved unless it is paused. */
  const beat = (o: { starved?: boolean; late?: number; busy?: true; mb?: number; pid?: number; beside?: () => void } = {}) => {
    const late = o.late ?? (o.starved ? 4000 : 0);
    m.clock.t += 1000 + late;
    m.compute(o.busy ? 1000 + late : 50);
    if (!m.frozen() && m.files.has(`/proc/${o.pid ?? 501}/io`)) m.moves(o.pid ?? 501, o.mb ?? (o.starved ? 1200 : 240));
    // While it measures on the spot the build goes on as before, and so may others (`beside`).
    m.during.fn = () => (m.frozen() || !m.files.has(`/proc/${o.pid ?? 501}/io`) || m.moves(o.pid ?? 501, (o.mb ?? 1200) / 2), o.beside?.());
    h.beat();
    m.turn();
  };
  return { m, h, beat, lines, found };
}

const HOLDER = "/h/.ducter/holders-home/a1/holder.json";
/** One starved beat with one clear cause. */
const starve = (x: ReturnType<typeof small>) => (x.beat(), x.beat({ starved: true }));
const at = (leaf: string) => `${MANAGER}/app.slice/${leaf}`;

describe("whose unit it is", () => {
  const find = (m: ReturnType<typeof machine>, pid = 100) => taskUnits({ fs: m.fs, dataDir: "/h/.ducter", pid, uid: UID, place }).map((u) => u.unit.split("/").pop());

  test("a service made on the fly in a task's folder, and a scope its agent started", () => {
    const { m } = small();
    m.proc(300, 200, "bash", { cwd: SCRATCH });
    m.transient(at("run-r1.scope"), "[Scope]\nMemoryMax=4G\n");
    m.proc(301, 300, "cargo", { unit: at("run-r1.scope"), cwd: SCRATCH });
    expect(find(m).sort()).toEqual(["build-x.service", "run-r1.scope"]);
  });

  test("the person's own are left alone, and so are an agent and its tool links", () => {
    const m = machine();
    m.proc(100, 1, "ducter", { unit: at("tmux-spawn-1.scope") });
    m.transient(at("tmux-spawn-1.scope"), "[Scope]\n");
    m.proc(200, 100, "codex", { unit: at("tmux-spawn-1.scope"), cwd: SCRATCH });
    m.proc(210, 200, "mcp-server", { unit: at("tmux-spawn-1.scope"), cwd: SCRATCH, pgrp: 210 });
    // Ducter started by hand in a tmux, a container or WSL shares its control group with the person's.
    m.proc(211, 1, "code-server", { unit: at("tmux-spawn-1.scope"), cwd: SCRATCH });
    m.proc(600, 1, "zsh", { unit: "/user.slice/user-1000.slice/session-4.scope", cwd: SCRATCH, tty: 34816 });
    m.proc(610, 1, "syncd", { unit: at("syncd.service"), cwd: SCRATCH }); // a service they installed
    // KDE and D-Bus start every app as a unit made on the fly, here with a worktree open.
    for (const [pid, leaf] of [[620, "app-code@1f.service"], [621, "dbus-:1.2-org.example.Edit@0.service"]] as const) {
      m.transient(at(leaf), "[Service]\nWorkingDirectory=/h/ducter/worktrees/app/fix\n");
      m.proc(pid, 1, "code", { unit: at(leaf), cwd: "/h/ducter/worktrees/app/fix" });
    }
    const one = (pid: number, leaf: string, o: { ppid?: number; cwd?: string; tty?: number }) => (m.transient(at(leaf)), m.proc(pid, o.ppid ?? 1, "make", { unit: at(leaf), cwd: SCRATCH, ...o }));
    one(640, "run-1.service", { cwd: "/h/dev/own" });
    one(641, "run-2.service", { tty: 34818 }); // with a terminal
    one(642, "run-3.service", { ppid: 600 }); // from their shell
    one(643, "run-4.scope", { ppid: 600 });
    one(644, "run-5.scope", { ppid: 100 }); // an agent in a scope of its own
    // It began elsewhere, and only its child looks in: nobody can tell whose it is.
    one(645, "run-6.service", { cwd: "/h" });
    m.proc(646, 645, "cargo", { unit: at("run-6.service"), cwd: SCRATCH });
    expect(find(m)).toEqual([]);
  });

  test("home and worker in one folder or one container: nothing of the other's Ducter or its agents", () => {
    const m = machine();
    const own = at("run-9.service");
    m.put(HOLDER, JSON.stringify({ pid: 110 }));
    m.transient(own, `[Service]\nWorkingDirectory=${SCRATCH}\n`);
    m.proc(110, 1, "ducter", { unit: own, cwd: SCRATCH });
    m.proc(200, 110, "claude", { unit: own, cwd: SCRATCH });
    expect(find(m, 900)).toEqual([]);
    // A Ducter nobody wrote down is known by being the same program as this one.
    const n = machine();
    n.transient(own, `[Service]\nWorkingDirectory=${SCRATCH}\n`);
    n.proc(700, 1, "ducter", { unit: own, cwd: SCRATCH });
    n.links.set("/proc/self/exe", "/h/.ducter/bin/ducter");
    n.links.set("/proc/700/exe", "/h/.ducter/bin/ducter (deleted)");
    expect(find(n)).toEqual([]);
  });
});

describe("a unit that starves Ducter is held back", () => {
  test("a starved beat and a clear cause: on record first, then the shell begins; nothing is ended", () => {
    const { m, h, beat, lines, found } = small();
    beat();
    expect(h.held()).toEqual([]);
    beat({ starved: true });
    expect(m.order.slice(0, 2)).toEqual([`${heldFile("home")}=…`, "shell"]);
    expect([h.held(), JSON.parse(m.files.get(`/h/.ducter/${heldFile("home")}`)!)]).toEqual([[`${CG}${UNIT}`], [`${CG}${UNIT}`]]);
    expect(found).toMatchObject([{ cwd: `${SCRATCH}/repo`, what: "rustc", unit: "build-x.service" }]);
    expect(lines).toEqual([expect.stringContaining("build-x.service keeps Ducter from answering and is held back in turns")]);
    expect(readRecords("/h/.ducter", m.fs)).toMatchObject([{ kind: "starved", unit: "build-x.service", top: [{ pid: 501, name: "rustc" }] }]);
  });

  test("while it still starves Ducter its runs stay short; once it is well they grow, and it is free within a minute", () => {
    const x = small();
    starve(x);
    for (let i = 0; i < 60; i++) x.beat(x.m.frozen() ? {} : { late: 1500, mb: 500 });
    expect(new Set(x.m.shells[0]!.said)).toEqual(new Set(["shorter"]));
    const t = x.m.clock.t;
    while (x.h.held().length && x.m.clock.t - t < 120_000) x.beat({ mb: 240 });
    expect(x.m.clock.t - t).toBeLessThanOrEqual(65_000);
    expect(x.m.shells[0]!.said.slice(-3)).toEqual(["longer", "longer", "longer"]);
    expect([x.m.frozen(), x.m.files.get(`/h/.ducter/${heldFile("home")}`)]).toEqual([false, "[]"]);
    expect(x.lines.at(-1)).toContain("runs as before");
  });

  test("it is past the part that read so much, or has ended: free at the next look; a terminal it opens later changes nothing", () => {
    const quiet = small();
    starve(quiet);
    for (let i = 0; i < 12; i++) quiet.beat({ mb: 1 });
    expect([quiet.h.held(), quiet.lines.at(-1)]).toEqual([[], expect.stringContaining("hardly uses the disk any more")]);
    const ended = small();
    starve(ended);
    ended.m.gone(500), ended.m.gone(501);
    for (let i = 0; i < 12; i++) ended.beat();
    expect([ended.h.held(), ended.lines.at(-1)]).toEqual([[], expect.stringContaining("has ended")]);
    const pty = small();
    starve(pty);
    pty.m.proc(502, 501, "pty-test", { unit: UNIT, cwd: SCRATCH, tty: 34900 });
    for (let i = 0; i < 20; i++) pty.beat(pty.m.frozen() ? {} : { late: 1500, mb: 500 });
    expect(pty.h.held()).toHaveLength(1);
  });

  test("late by its own computing, not late, or no clear cause: nobody is touched", () => {
    const busy = small(); // Ducter's own loop is busy
    for (let i = 0; i < 20; i++) busy.beat({ late: 4000, busy: true, mb: 1200 });
    const fast = small(); // it reads as much, and Ducter answers in time
    for (let i = 0; i < 20; i++) fast.beat({ mb: 1200 });
    const little = small(); // a slow disk, hardly used
    for (let i = 0; i < 20; i++) little.beat({ starved: true, mb: 5 });
    const other = small(); // somebody else's backup does most of it
    const temp = small(); // files one process wrote and another deleted before they reached the disk, beside that backup
    for (const x of [other, temp]) x.m.proc(700, 1, "backup", { unit: "/system.slice/backup.service", cwd: "/" });
    for (let i = 1; i < 20; i++) {
      other.beat({ starved: true, mb: 1200, beside: () => other.m.moves(700, 1000) });
      temp.beat({
        starved: true,
        pid: 1,
        beside: () => {
          temp.m.moves(700, 600);
          temp.m.put("/proc/501/io", `read_bytes: 0\nwrite_bytes: ${i * 2000 * MB}\ncancelled_write_bytes: 0\n`);
          temp.m.put("/proc/500/io", `read_bytes: 0\nwrite_bytes: 0\ncancelled_write_bytes: ${i * 2000 * MB}\n`);
        },
      });
    }
    const asleep = small(); // a computer that slept: nobody moves anything after it
    asleep.beat(), asleep.beat({ late: 3_600_000, mb: 0 });
    for (const x of [busy, fast, little, other, temp, asleep]) expect([x.h.held(), x.found]).toEqual([[], []]);
  });

  test("a unit's short-lived compilers count by what the unit read back, also those that ended", () => {
    const x = small();
    let pages = 0;
    const back = (mb: number) => x.m.put(`${CG}${UNIT}/memory.stat`, `workingset_refault_anon 0\nworkingset_refault_file ${(pages += mb * 256)}\n`);
    back(0);
    x.beat();
    x.m.proc(700, 1, "x", { unit: "/system.slice/x.service" });
    const beside = () => {
      x.m.gone(501);
      x.m.proc(501, 500, "rustc", { unit: UNIT, cwd: `${SCRATCH}/repo` });
      x.m.moves(700, 600); // the same bytes as the disks count them
      back(600);
    };
    x.beat({ starved: true, mb: 0, beside });
    expect(x.h.held()).toHaveLength(1);
  });
});

test("a beat over two minutes late is a computer that slept: nobody is measured or held for it", () => {
  const x = small();
  x.beat(), x.beat({ late: 121_000, mb: 1200 });
  expect(x.h.held()).toEqual([]);
  x.beat({ starved: true });
  expect(x.h.held()).toHaveLength(1);
});

test("somebody else starves it: the measuring, which holds the loop, comes at most every ten seconds", () => {
  const x = small();
  x.m.proc(700, 1, "backup", { unit: "/system.slice/backup.service", cwd: "/" });
  let looks = 0;
  const from = x.m.clock.t;
  for (let i = 0; i < 20; i++) x.beat({ late: 1000, mb: 0, beside: () => (looks++, x.m.moves(700, 2000)) });
  expect([looks > 1, looks <= (x.m.clock.t - from) / 10_000 + 1]).toEqual([true, true]);
});

test("a shell that is gone with the unit still paused: it stays on record, and is let go as soon as that takes", () => {
  const x = small();
  starve(x);
  const record = () => JSON.parse(x.m.files.get(`/h/.ducter/${heldFile("home")}`)!);
  const w = x.m.fs.write;
  x.m.fs.write = (p, s) => !p.endsWith("cgroup.freeze") && w(p, s);
  x.m.shells[0]!.gone();
  x.beat();
  expect([x.h.held(), x.m.frozen(), record()]).toEqual([[], true, [`${CG}${UNIT}`]]);
  x.m.fs.write = w;
  x.beat();
  expect([x.m.frozen(), record()]).toEqual([false, []]);
});

test("a full disk: nothing is paused that isn't on record; tried once a minute, said once", () => {
  const x = small();
  const w = x.m.fs.write;
  const tries: number[] = [];
  x.m.fs.write = (p, s) => (p.includes("held-back") ? (tries.push(x.m.clock.t), false) : w(p, s));
  starve(x);
  while (x.m.clock.t - tries[0]! < 150_000) x.beat({ starved: true });
  expect([x.m.shells, x.lines.length, tries.length]).toEqual([[], 1, 3]);
  x.m.fs.write = w;
  while (!x.m.shells.length && x.m.clock.t - tries[0]! < 300_000) x.beat({ starved: true });
  expect(x.found).toHaveLength(1);
});

test("Ducter stopping lets it go; killed with its shell, the next start does, and keeps what didn't take on record", () => {
  const a = small();
  starve(a);
  a.h.stop();
  expect([a.m.frozen(), a.h.held()]).toEqual([false, []]);
  const b = small();
  starve(b);
  const record = () => JSON.parse(b.m.files.get(`/h/.ducter/${heldFile("home")}`)!);
  const w = b.m.fs.write;
  b.m.fs.write = (p, s) => !p.endsWith("cgroup.freeze") && w(p, s);
  expect([letGoLeft("/h/.ducter", "home", b.m.fs), record()]).toEqual([[`${CG}${UNIT}`], [`${CG}${UNIT}`]]);
  b.m.fs.write = w;
  expect([letGoLeft("/h/.ducter", "home", b.m.fs), record(), b.m.frozen()]).toEqual([[], [], false]);
});

describe("the shell itself", () => {
  const until = async (ok: () => boolean, ms = 8000) => {
    for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await Bun.sleep(10);
    return ok();
  };
  const lab = async (fn: (o: { dir: string; file: string; is: () => string; begin: (pause: number) => Promise<ReturnType<typeof turns>>; over: () => boolean }) => Promise<void>, was = "0") => {
    const dir = mkdtempSync(join(tmpdir(), "turns-"));
    const file = join(dir, "cgroup.freeze");
    writeFileSync(file, `${was}\n`);
    let over = false;
    let armed = false;
    let t: ReturnType<typeof turns> | undefined;
    const is = () => readFileSync(file, "utf8").trim();
    try {
      await fn({ dir, file, is, over: () => over, begin: async (pause) => ((t = turns(dir, () => void (armed = true), () => void (over = true), pause)), expect(await until(() => armed)).toBe(true), t) });
    } finally {
      t?.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test("it takes the turns by its own clock, also while this process hangs", () =>
    lab(async ({ is, begin }) => {
      await begin(1);
      expect(await until(() => is() === "1")).toBe(true);
      const seen = new Set<string>();
      for (const end = Date.now() + 2600; Date.now() < end; ) seen.add(is()); // never yields, as one that hangs
      expect([...seen].filter(Boolean).sort()).toEqual(["0", "1"]);
    }));

  test("told to stop it lets go and is gone at once, with its sleep", () =>
    lab(async ({ is, begin, over }) => {
      const t = await begin(3137);
      expect(await until(() => is() === "1")).toBe(true);
      const from = Date.now();
      t.stop();
      expect(await until(over)).toBe(true);
      expect([is(), Date.now() - from < 1000]).toEqual(["0", true]);
      expect(Bun.spawnSync(["pgrep", "-f", "^sleep 3137$"]).stdout.toString()).toBe("");
    }));

  test("somebody else's pause is waited out and never undone", () =>
    lab(async ({ is, begin, over }) => {
      const t = await begin(1);
      await Bun.sleep(1500);
      expect(is()).toBe("1");
      t.stop();
      expect(await until(over)).toBe(true);
      expect(is()).toBe("1");
    }, "1"));

  /** The shell of a folder, by its command line. */
  const pidOf = (dir: string) => Number(Bun.spawnSync(["pgrep", "-f", `sh ${dir}/`]).stdout.toString().split("\n")[0]);

  test("killed outright, its own pause is let go, and somebody else's is not", async () => {
    for (const was of ["0", "1"])
      await lab(async ({ dir, is, begin, over }) => {
        await begin(30);
        expect(await until(() => is() === "1")).toBe(true);
        process.kill(pidOf(dir), "SIGKILL");
        expect(await until(over)).toBe(true);
        expect(is()).toBe(was);
      }, was);
  });

  // Linux, where one process can be given a limit; root has none.
  test.skipIf(process.platform !== "linux" || process.getuid?.() === 0 || !Bun.which("prlimit"))("no process left for its sleep: the unit isn't left paused", () =>
    lab(async ({ dir, is, begin, over }) => {
      await begin(1);
      expect(await until(() => is() === "1")).toBe(true);
      expect(await until(() => is() === "0")).toBe(true);
      expect(Bun.spawnSync(["prlimit", `--pid=${pidOf(dir)}`, "--nproc=1"]).exitCode).toBe(0);
      expect(await until(over)).toBe(true);
      expect(is()).toBe("0");
    }));

  test("its Ducter gone, it lets go by the end of the pause and ends", () =>
    lab(async ({ dir, is }) => {
      const child = Bun.spawn([process.execPath, "-e", `const { turns } = await import(${JSON.stringify(join(import.meta.dir, "../src/home-first.ts"))}); turns(${JSON.stringify(dir)}, () => {}, () => {}, 2); setInterval(() => {}, 1000);`]);
      expect(await until(() => is() === "1")).toBe(true);
      child.kill("SIGKILL");
      await child.exited;
      expect(await until(() => is() === "0", 4000)).toBe(true);
      await Bun.sleep(1500);
      expect(is()).toBe("0");
    }));
});
