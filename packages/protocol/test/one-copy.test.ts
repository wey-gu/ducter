// D1127: a download ends when nothing arrives for a while, never for how long it took.
import { afterEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brokeOff, cloneReason, cloneRepo, realGitSpawn } from "../src/clone.ts";

const PATH = process.env.PATH;
const dirs: string[] = [];
afterEach(() => {
  process.env.PATH = PATH;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
/** A git that does what `sh` says. */
function fakeGit(sh: string) {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "ducter-stall-")));
  dirs.push(d);
  writeFileSync(join(d, "git"), `#!/bin/sh\n${sh}\n`);
  chmodSync(join(d, "git"), 0o755);
  return { env: { PATH: `${d}:${PATH}` }, dir: d };
}

test("slow but arriving runs past the limit; silent is stopped; progress is told and left out of git's words", async () => {
  const slow = fakeGit(`for i in 1 2 3 4 5 6 7 8 9 10 11 12; do printf 'Receiving objects:  %s%% (1/9), 1 MiB | 13 KiB/s\\r' $i >&2; sleep 0.1; done; echo 'fatal: early EOF' >&2; exit 128`);
  let heard = 0;
  const r = await realGitSpawn(["clone"], { env: slow.env, stallMs: 1000, onProgress: () => heard++ });
  expect(r).toEqual({ code: 128, err: "fatal: early EOF" });
  expect(heard).toBeGreaterThan(3);
  const silent = fakeGit("exec sleep 20");
  const at = Date.now();
  expect(await realGitSpawn(["clone"], { env: silent.env, stallMs: 200 })).toMatchObject({ timedOut: true });
  expect(Date.now() - at).toBeLessThan(5000);
});

test("a clone has no limit in all, only one without news; a second asker hears the same progress", async () => {
  const dataDir = realpathSync(mkdtempSync(join(tmpdir(), "ducter-stall-")));
  dirs.push(dataDir);
  let o!: { timeoutMs?: number; stallMs?: number; onProgress?: () => void };
  let end!: () => void;
  const spawn = async (args: string[], x: typeof o) => {
    o = x;
    mkdirSync(args.at(-1)!, { recursive: true });
    await new Promise<void>((r) => (end = r));
    return { code: 143, err: "", timedOut: true };
  };
  const heard = [0, 0];
  const a = cloneRepo("a/b", { dataDir, spawn, onProgress: () => heard[0]!++ });
  while (!o) await Bun.sleep(1);
  const b = cloneRepo("a/b", { dataDir, spawn, onProgress: () => heard[1]!++ });
  o.onProgress!();
  expect(heard).toEqual([1, 1]);
  expect(o.timeoutMs).toBeUndefined();
  expect(o.stallMs).toBe(5 * 60_000);
  end();
  expect(await a).toMatchObject({ ok: false, reason: "timeout", message: "Nothing arrived for 5 minutes, so the download was stopped." });
  expect(await b).toMatchObject({ ok: false, reason: "timeout" });
});

test("a connection that broke off is the network; a refusal that also hung up, or a full disk, is not", () => {
  const broke = "error: RPC failed; curl 18 transfer closed with outstanding read data remaining\nfatal: early EOF\nfatal: could not fetch 1c8a from promisor remote";
  expect(cloneReason(broke)).toBe("network");
  expect(brokeOff(broke)).toBe(true);
  expect(cloneReason("git@github.com: Permission denied (publickey).\nfatal: the remote end hung up unexpectedly")).toBe("no_access");
  expect(cloneReason("fatal: write error: No space left on device\nfatal: early EOF")).toBe("failed");
});
