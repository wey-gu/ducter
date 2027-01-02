// D1100 phase 2 (design/link.md, "The holder"): the process that keeps this computer's sessions
// while Ducter itself comes and goes. `ducter hold <folder>` is started by Ducter, never by a person.
import { createAgentPlugins } from "@ducter/core/src/plugins/agent.ts";
import { startMemoryWatch } from "@ducter/core/src/memory-watch.ts";
import { outsidePrograms } from "@ducter/core/src/task-programs.ts";
import * as runnerMod from "@ducter/runner";
import { spawn } from "node:child_process";
import { closeSync, linkSync, mkdirSync, openSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { isCompiled } from "./doctor.ts";
import { scriptedHarness } from "./scripted.ts";
import { stampConsole } from "./uplink.ts";

/** A home and a worker may share a data folder: each has its own holders. */
export const holdersRoot = (dataDir: string, role: "home" | "worker" = "worker") => join(dataDir, role === "home" ? "holders-home" : "holders");

/** The home's side of its own sessions' process (home-sessions.ts), or none where there isn't one. */
export function homeHolders(o: { dataDir: string; port: number }): runnerMod.OpenHolders | undefined {
  if (!holderOn()) return undefined;
  return ({ lost }) =>
    runnerMod.createHolders({
      root: holdersRoot(o.dataDir, "home"),
      version: pkg.version,
      start: (dir) => beginHolder({ dir, dataDir: o.dataDir }),
      at: () => ({ url: `http://127.0.0.1:${o.port}`, token: "", here: true, ...(process.env.PATH ? { path: process.env.PATH } : {}) }),
      lost,
      log: (line) => console.log(`[ducter] ${line}`),
    });
}

/**
 * Whether sessions here get a process of their own. Linux and a Mac: yes (D1204; folders macOS guards by
 * path stay out of it, `allowedByPath`). Windows: not yet.
 */
export function holderOn(env: Record<string, string | undefined> = process.env, os: string = process.platform): boolean {
  if (env.DUCTER_HOLDER === "off") return false;
  return os === "linux" || os === "darwin";
}

export async function cmdHold(dir: string, dataDir: string): Promise<number> {
  stampConsole();
  // The service that began it may be told to stop, the terminal closed: this one stays (it is told to
  // leave over its socket). SIGTERM still ends it: the computer is shutting down.
  process.on("SIGHUP", () => {});
  process.on("SIGINT", () => {});
  void runnerMod.startLoginEnv();
  startMemoryWatch({ dataDir, outside: outsidePrograms(dataDir, () => [process.pid]) });
  const oar = process.env.DUCTER_SCRIPTED_MODEL === "1" ? scriptedHarness(runnerMod) : runnerMod.createOarHarnessPort({ dataDir });
  return new Promise<number>((done) => {
    const holder = runnerMod.startHolder({
      dir,
      dataDir,
      version: pkg.version,
      // Read again for each session: an agent added or a key copied here since this process began counts.
      harness: { ...oar, start: (spec) => runnerMod.compositeHarnessPort(oar, createAgentPlugins({ dataDir })).start(spec) },
      freshKeys: () => runnerMod.createKeyShelf({ dataDir }),
      log: (line) => console.log(line),
      path: (p) => void (process.env.PATH = p),
      left: (why) => (console.log(`left: ${why}`), done(0)),
    });
    process.on("SIGTERM", () => void holder.stop());
    console.log(`holding sessions for Ducter ${pkg.version}`);
  });
}

/** The ways to begin it, best first: outside the service's control group, else only in a session of its own. */
export function holdCommands(o: { bin: string[]; dir: string; dataDir: string; os?: string; underSystemd?: boolean }): string[][] {
  const run = [...o.bin, "hold", o.dir, "--data-dir", o.dataDir];
  if ((o.os ?? process.platform) !== "linux" || !(o.underSystemd ?? Boolean(process.env.INVOCATION_ID))) return [run];
  const scope = ["systemd-run", "--user", "--scope", "--quiet", "--collect"];
  // As in the service's own unit (D524): memory runs short in here before it does for the whole
  // computer, and a child the kernel stops takes only itself. An older systemd doesn't know one of these
  // for a scope.
  return [[...scope, "--property=OOMPolicy=continue", "--property=MemoryMax=90%", ...run], [...scope, ...run], run];
}

/** Starts a holder on this folder. Its card says when it is there. */
export async function beginHolder(o: { dir: string; dataDir: string }): Promise<void> {
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  let bin = [process.execPath, ...(isCompiled() ? [] : [resolve(import.meta.dir, "main.ts")])];
  if (isCompiled() && process.platform === "linux") {
    // An update replaces the program under it, and it starts children from the program: a name of its own.
    const own = join(o.dir, "ducter");
    try {
      rmSync(own, { force: true });
      linkSync(process.execPath, own);
      bin = [own];
    } catch {
      /* another disk: the shared one */
    }
  }
  const before = runnerMod.readHolderCard(o.dir)?.key;
  const log = join(dirname(o.dir), "holder.log");
  const fd = openSync(log, "a", 0o600);
  try {
    for (const cmd of holdCommands({ bin, dir: o.dir, dataDir: o.dataDir })) {
      let ended = false;
      const p = spawn(cmd[0]!, cmd.slice(1), { detached: true, stdio: ["ignore", fd, fd], env: process.env });
      p.on("error", () => (ended = true));
      p.on("exit", () => (ended = true));
      p.unref();
      for (const end = Date.now() + 15_000; Date.now() < end && !ended; await Bun.sleep(25)) {
        const card = runnerMod.readHolderCard(o.dir);
        if (card && card.key !== before) return;
      }
      if (!ended) p.kill();
    }
  } finally {
    closeSync(fd);
  }
  throw new Error(`no holder for ${basename(o.dir)}: sessions stay in Ducter's own process (see ${log})`);
}

/** Stopping Ducter on this computer stops its sessions: every holder here is told to leave. */
export async function stopHolders(dataDir: string): Promise<void> {
  for (const role of ["home", "worker"] as const) {
    const holders = runnerMod.createHolders({ root: holdersRoot(dataDir, role), version: pkg.version, start: () => Promise.reject(new Error("not now")) });
    await holders.find();
    holders.stop();
    for (const end = Date.now() + 10_000; Date.now() < end && holders.count(); ) await Bun.sleep(50);
    holders.close();
  }
}
