import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appFile } from "../src/app-update.ts";
import { createReleaseWatch } from "../src/release.ts";
import {
  assetName,
  finish,
  isMacHeadless,
  launchdFinishPlist,
  launchdService,
  launchFinish,
  macAppBundle,
  planFile,
  readResult,
  realSys,
  rollBackWhy,
  settledMacApp,
  stage,
  swapAppBundle,
  writeAlive,
  type FinishPlan,
  type SwapFs,
  type UpdateSys,
} from "../src/update.ts";
import { createUpdates } from "../src/updates.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

function tmp(): string {
  const t = tempDir();
  stops.push(t.cleanup);
  return t.dir;
}

/** Fake filesystem for macOS .app bundle swap & rollback tests (works identically on any OS). */
function fakeAppFs(o: { entries: Record<string, string>; unwritable?: string[]; failRenameTo?: string }): SwapFs & { entries: Record<string, string> } {
  const entries: Record<string, string> = { ...o.entries };
  const unwritable = new Set(o.unwritable ?? []);
  return {
    entries,
    realpathSync: (p) => p,
    accessSync(p) {
      if (unwritable.has(p)) throw Object.assign(new Error(`EACCES: ${p}`), { code: "EACCES" });
    },
    copyFileSync(src, dst) {
      entries[dst] = entries[src] ?? "";
    },
    chmodSync() {},
    rmSync(p) {
      delete entries[p];
    },
    linkSync(a, b) {
      entries[b] = entries[a] ?? "";
    },
    renameSync(a, b) {
      if (o.failRenameTo && b === o.failRenameTo) throw new Error("simulated rename failure");
      if (!(a in entries)) throw new Error(`ENOENT: ${a}`);
      entries[b] = entries[a]!;
      delete entries[a];
    },
    existsSync: (p) => p in entries,
  };
}

describe("macOS headless .app detection & helpers", () => {
  test("assetName builds macOS DMG filenames for arm64 and x64", () => {
    expect(assetName("0.1.242", "arm64", "darwin")).toBe("Ducter-0.1.242-arm64.dmg");
    expect(assetName("0.1.242", "aarch64", "darwin")).toBe("Ducter-0.1.242-arm64.dmg");
    expect(assetName("0.1.242", "x64", "darwin")).toBe("Ducter-0.1.242-x64.dmg");
  });

  test("isMacHeadless matches darwin Ducter.app helpers (including symlinks) under launchd or --headless", () => {
    const execPath = "/Applications/Ducter.app/Contents/Helpers/ducter";
    expect(isMacHeadless({ platform: "darwin", execPath, env: { DUCTER_SUPERVISOR: "launchd" } })).toBe(true);
    expect(isMacHeadless({ platform: "darwin", execPath, env: { DUCTER_HEADLESS: "1" } })).toBe(true);
    expect(isMacHeadless({ platform: "darwin", execPath, env: {} })).toBe(false);
    expect(isMacHeadless({ platform: "darwin", execPath: "/Users/alice/.local/bin/ducter", env: { DUCTER_SUPERVISOR: "launchd" } })).toBe(false);
    expect(
      isMacHeadless({
        platform: "darwin",
        execPath: "/Users/alice/.local/bin/ducter",
        env: { DUCTER_SUPERVISOR: "launchd" },
        fs: { realpathSync: () => execPath },
      }),
    ).toBe(true);
    expect(isMacHeadless({ platform: "linux", execPath, env: { DUCTER_SUPERVISOR: "launchd" } })).toBe(false);
  });

  test("macAppBundle & settledMacApp locate installed app and reject DMG / translocation / updates copies", () => {
    expect(macAppBundle("/Applications/Ducter.app/Contents/Helpers/ducter")).toBe("/Applications/Ducter.app");
    expect(macAppBundle("/Users/alice/.local/bin/ducter")).toBeUndefined();
    expect(settledMacApp("/Applications/Ducter.app", "/Users/alice/.ducter-home")).toBe(true);
    expect(settledMacApp("/Volumes/Ducter/Ducter.app", "/Users/alice/.ducter-home")).toBe(false);
    expect(settledMacApp("/private/var/folders/x/AppTranslocation/abc/d/Ducter.app")).toBe(false);
    expect(settledMacApp("/Users/alice/.ducter-home/updates/previous/Ducter.app", "/Users/alice/.ducter-home")).toBe(false);
  });

  test("launchdFinishPlist XML-escapes hostile characters in paths and labels", () => {
    const xml = launchdFinishPlist({
      label: "ducter.update.finish.1",
      prev: "/Applications/.Ducter.prev/Contents/Helpers/ducter",
      planPath: "/Users/a&b/<c>'\"/plan.json",
      dataDir: "/Users/a&b/<c>'\"/data",
    });
    expect(xml).toContain("<key>LaunchOnlyOnce</key>\n  <true/>");
    expect(xml).toContain("/Users/a&amp;b/&lt;c&gt;&apos;&quot;/plan.json");
    expect(xml).not.toContain("<c>");
  });
});

describe("macOS headless DMG staging", () => {
  function dmgFixture(version: string, o: { notarized?: boolean } = {}) {
    const payload = Buffer.from(`fake-dmg-bytes-${version}`);
    const name = assetName(version, "arm64", "darwin");
    const sum = createHash("sha256").update(payload).digest("hex");
    const calls: string[][] = [];
    const sys: UpdateSys = {
      fetch: async (url) => {
        const s = String(url);
        if (s.endsWith("/SHA256SUMS.txt")) return new Response(`${sum}  ${name}\n`, { status: 200 });
        if (s.endsWith(`/${name}`)) return new Response(payload, { status: 200, headers: { "content-length": String(payload.length) } });
        return new Response("not found", { status: 404 });
      },
      async run(argv) {
        calls.push(argv);
        if (argv[0] === "hdiutil" && argv[1] === "attach") {
          const mnt = argv[argv.indexOf("-mountpoint") + 1]!;
          mkdirSync(join(mnt, "Ducter.app", "Contents", "Helpers"), { recursive: true });
          writeFileSync(join(mnt, "Ducter.app", "Contents", "Helpers", "ducter"), "fake-helper");
          return { code: 0, out: "" };
        }
        if (argv[0] === "hdiutil" && argv[1] === "detach") return { code: 0, out: "" };
        if (argv[0] === "spctl") {
          return o.notarized === false
            ? { code: 3, out: "rejected (the code is valid but does not seem to be an app)" }
            : { code: 0, out: "accepted\nsource=Notarized Developer ID" };
        }
        if (argv[0] === "ditto") {
          const dst = argv[2]!;
          mkdirSync(join(dst, "Contents", "Helpers"), { recursive: true });
          writeFileSync(join(dst, "Contents", "Helpers", "ducter"), "fake-helper");
          return { code: 0, out: "" };
        }
        if (argv[1] === "--version") return { code: 0, out: `ducter ${version} (abc1234, bun 1.4.4, single binary, darwin-arm64)` };
        if (argv[1] === "doctor") return { code: 0, out: JSON.stringify({ ok: true, checks: [] }) };
        return { code: 0, out: "" };
      },
      freeBytes: () => 5e9,
      sleep: async () => {},
      now: () => 1_700_000_000_000,
    };
    return { sys, calls };
  }

  test("downloads DMG, verifies SHA-256 and Notarized Developer ID, copies bundle, detaches DMG, and self-checks helper", async () => {
    const dataDir = tmp();
    const { sys, calls } = dmgFixture("0.1.242", { notarized: true });
    const r = await stage(sys, { dataDir, current: "0.1.238", to: "0.1.242", arch: "arm64", platform: "darwin" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.bundle?.endsWith("Ducter.app")).toBe(true);
      expect(r.binary.replace(/\\/g, "/")).toContain("Ducter.app/Contents/Helpers/ducter");
    }
    expect(calls.some((c) => c[0] === "hdiutil" && c[1] === "attach")).toBe(true);
    expect(calls.some((c) => c[0] === "spctl")).toBe(true);
    expect(calls.some((c) => c[0] === "ditto")).toBe(true);
    expect(calls.some((c) => c[0] === "hdiutil" && c[1] === "detach")).toBe(true);
  });

  test("refuses unnotarized DMG with checksum error and still detaches mount point", async () => {
    const dataDir = tmp();
    const { sys, calls } = dmgFixture("0.1.242", { notarized: false });
    const r = await stage(sys, { dataDir, current: "0.1.238", to: "0.1.242", arch: "arm64", platform: "darwin" });
    expect(r).toMatchObject({ ok: false, reason: "checksum" });
    expect(calls.some((c) => c[0] === "hdiutil" && c[1] === "detach")).toBe(true);
  });
});

describe("macOS .app bundle swap, rollback, and launchd restart", () => {
  test("swaps bundle atomically, keeps previous without .app suffix (#324), escapes pgrep regex, refreshes LaunchServices, and rolls back cleanly", async () => {
    const fs = fakeAppFs({ entries: { "/Applications/Ducter.app": "0.1.238" } });
    const calls: string[][] = [];
    const sys: Pick<UpdateSys, "run"> = {
      async run(argv) {
        calls.push(argv);
        if (argv[0] === "pgrep") return { code: 1, out: "" }; // GUI not running
        if (argv[0] === "ditto") {
          fs.entries[argv[2]!] = "0.1.242";
          return { code: 0, out: "" };
        }
        return { code: 0, out: "" };
      },
    };
    const r = await swapAppBundle(sys, "/tmp/staged/Ducter.app", "/Applications/Ducter.app/Contents/Helpers/ducter", { fs });
    expect(r).toEqual({
      ok: true,
      target: "/Applications/Ducter.app",
      prev: "/Applications/.Ducter.prev",
      prevBinary: "/Applications/.Ducter.prev/Contents/Helpers/ducter",
    });
    expect(calls.find((c) => c[0] === "pgrep")?.[2]).toBe("/Applications/Ducter\\.app/Contents/MacOS/");
    expect(fs.entries["/Applications/Ducter.app"]).toBe("0.1.242");
    expect(fs.entries["/Applications/.Ducter.prev"]).toBe("0.1.238");
    expect(calls.some((c) => c[0].endsWith("lsregister") && c[1] === "-u" && c[2] === "/Applications/.Ducter.prev")).toBe(true);
    expect(calls.some((c) => c[0].endsWith("lsregister") && c[1] === "-f" && c[2] === "/Applications/Ducter.app")).toBe(true);

    // Rollback puts .Ducter.prev back as /Applications/Ducter.app and keeps .Ducter.failed
    expect(rollBackWhy("/Applications/Ducter.app", { bundle: true, fs })).toBeUndefined();
    expect(fs.entries["/Applications/Ducter.app"]).toBe("0.1.238");
    expect(fs.entries["/Applications/.Ducter.failed"]).toBe("0.1.242");
  });

  test("restores original bundle if atomic rename fails mid-swap", async () => {
    const fs = fakeAppFs({ entries: { "/Applications/Ducter.app": "0.1.238" } });
    const sys: Pick<UpdateSys, "run"> = {
      async run(argv) {
        if (argv[0] === "pgrep") return { code: 1, out: "" };
        if (argv[0] === "ditto") {
          fs.entries[argv[2]!] = "0.1.242";
          return { code: 0, out: "" };
        }
        return { code: 0, out: "" };
      },
    };
    // Simulate rename of .Ducter.app.new -> /Applications/Ducter.app failing once, then rollback succeeds
    let failedOnce = false;
    const baseRename = fs.renameSync;
    fs.renameSync = (a, b) => {
      if (a === "/Applications/.Ducter.app.new" && b === "/Applications/Ducter.app" && !failedOnce) {
        failedOnce = true;
        throw new Error("EXDEV");
      }
      baseRename(a, b);
    };
    const r = await swapAppBundle(sys, "/tmp/staged/Ducter.app", "/Applications/Ducter.app/Contents/Helpers/ducter", { fs });
    expect(r).toMatchObject({ ok: false, reason: "failed" });
    expect(fs.entries["/Applications/Ducter.app"]).toBe("0.1.238");
    expect(fs.entries["/Applications/.Ducter.app.new"]).toBeUndefined();
  });

  test("refuses swap when GUI Ducter.app is open or bundle is unwritable", async () => {
    const fs = fakeAppFs({ entries: { "/Applications/Ducter.app": "0.1.238" } });
    const busySys: Pick<UpdateSys, "run"> = { async run(argv) { return argv[0] === "pgrep" ? { code: 0, out: "12345" } : { code: 0, out: "" }; } };
    expect(await swapAppBundle(busySys, "/tmp/staged/Ducter.app", "/Applications/Ducter.app/Contents/Helpers/ducter", { fs })).toMatchObject({ ok: false, reason: "busy" });

    const roFs = fakeAppFs({ entries: { "/Applications/Ducter.app": "0.1.238" }, unwritable: ["/Applications/Ducter.app"] });
    const okSys: Pick<UpdateSys, "run"> = { async run() { return { code: 1, out: "" }; } };
    expect(await swapAppBundle(okSys, "/tmp/staged/Ducter.app", "/Applications/Ducter.app/Contents/Helpers/ducter", { fs: roFs })).toMatchObject({ ok: false, reason: "not_writable" });
  });

  test("launchdService discovers exact custom LaunchAgent label without prefix collision", async () => {
    const agentsDir = tmp();
    writeFileSync(
      join(agentsDir, "com.example.ducter-home.plist"),
      `<plist><dict>
        <key>Label</key><string>com.example.ducter-home</string>
        <key>ProgramArguments</key><array>
          <string>/Applications/Ducter.app/Contents/Helpers/ducter</string>
          <string>up</string><string>--headless</string><string>--data-dir</string><string>/Users/alice/.ducter-home</string>
        </array>
      </dict></plist>`,
    );
    writeFileSync(
      join(agentsDir, "com.example.ducter-default.plist"),
      `<plist><dict>
        <key>Label</key><string>com.example.ducter-default</string>
        <key>ProgramArguments</key><array>
          <string>/Applications/Ducter.app/Contents/Helpers/ducter</string>
          <string>up</string><string>--headless</string><string>--data-dir</string><string>/Users/alice/.ducter</string>
        </array>
      </dict></plist>`,
    );
    const sys: Pick<UpdateSys, "run"> = {
      async run(argv) {
        return argv[0] === "/bin/launchctl" && argv[1] === "print" && (argv[2] === "gui/502/com.example.ducter-home" || argv[2] === "gui/502/com.example.ducter-default")
          ? { code: 0, out: "state = running" }
          : { code: 113, out: "not found" };
      },
    };
    // Exact match for /Users/alice/.ducter-home
    expect(
      await launchdService(sys, {
        env: { XPC_SERVICE_NAME: "0" },
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        dataDir: "/Users/alice/.ducter-home",
        agentsDir,
        uid: 502,
      }),
    ).toEqual({ label: "com.example.ducter-home", uid: 502 });

    // Prefix /Users/alice/.ducter must match com.example.ducter-default, never com.example.ducter-home
    expect(
      await launchdService(sys, {
        env: { XPC_SERVICE_NAME: "0" },
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        dataDir: "/Users/alice/.ducter",
        agentsDir,
        uid: 502,
      }),
    ).toEqual({ label: "com.example.ducter-default", uid: 502 });
  });

  test("launchFinish bootstraps a one-shot launchd helper and finish kickstarts custom LaunchAgent and cleans up", async () => {
    const dataDir = tmp();
    const calls: string[][] = [];
    let now = 1_700_000_000_000;
    const sys: UpdateSys = {
      fetch: async () => new Response("", { status: 503 }),
      async run(argv) {
        calls.push(argv);
        if (argv[0] === "/bin/launchctl" && argv[1] === "kickstart") {
          writeAlive(dataDir, "0.1.242", new Date(now + 1000).toISOString());
        }
        return { code: 0, out: "" };
      },
      freeBytes: () => 5e9,
      sleep: async (ms) => {
        now += ms;
      },
      now: () => now,
    };
    const plan: FinishPlan = {
      dataDir,
      target: "/Applications/Ducter.app",
      from: "0.1.238",
      to: "0.1.242",
      role: "home",
      port: 7777,
      unit: "com.example.ducter-home",
      restart: "launchd",
      label: "com.example.ducter-home",
      uid: 502,
      bundle: true,
      startedAt: new Date(now).toISOString(),
    };
    const lf = await launchFinish(sys, plan, "/Applications/.Ducter.prev/Contents/Helpers/ducter");
    expect(lf).toBeUndefined();
    const helperPlist = join(dataDir, "updates", "finish-helper.plist");
    expect(existsSync(helperPlist)).toBe(true);
    expect(readFileSync(helperPlist, "utf8")).toContain("/Applications/.Ducter.prev/Contents/Helpers/ducter");
    expect(calls.some((c) => c[0] === "/bin/launchctl" && c[1] === "bootstrap" && c[2] === "gui/502")).toBe(true);

    const savedPlan = JSON.parse(readFileSync(planFile(dataDir), "utf8")) as FinishPlan;
    const res = await finish(sys, savedPlan, 5_000);
    expect(res).toMatchObject({ ok: true, from: "0.1.238", to: "0.1.242" });
    expect(readResult(dataDir)).toMatchObject({ ok: true, to: "0.1.242" });
    expect(calls.some((c) => c[0] === "/bin/launchctl" && c[1] === "kickstart" && c[2] === "-k" && c[3] === "gui/502/com.example.ducter-home")).toBe(true);
    expect(existsSync(helperPlist)).toBe(false);
  });
});

describe("createUpdates routing & restart recovery for macOS headless vs desktop GUI", () => {
  test("headless launchd Mac falls back to self-update when GUI app.json is absent, prefers askApp when GUI is awake, and settles cleanly after restart", async () => {
    const dir = tmp();
    const release = createReleaseWatch({ dataDir: dir, timer: false, env: {}, fetch: async () => new Response(JSON.stringify({ tag_name: "v0.1.242" })) });
    await release.check(true);

    let ranSelf = false;
    let askedGui = false;
    const phases: string[] = [];
    const uHeadless = createUpdates({
      dataDir: dir,
      log: { append: (e: { kind?: string; body?: any }) => (e?.kind === "device_update" && phases.push(e.body.phase), {}) } as any,
      release,
      sys: { ...realSys, sleep: async () => {} },
      self: {
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        how: "app",
        arch: "arm64",
        platform: "darwin",
        port: 7777,
        env: { DUCTER_SUPERVISOR: "launchd" },
      },
      name: () => "Home Mac",
      version: "0.1.238",
      autoEveryMs: 0,
      resultWatchMs: 0,
      run: async (i) => {
        ranSelf = i.platform === "darwin" && i.to === "0.1.242";
        i.onPhase?.("verifying");
        i.onPhase?.("waiting");
        i.onPhase?.("restarting");
        writeFileSync(join(dir, "updates", "result.json"), JSON.stringify({ from: "0.1.238", to: "0.1.242", ok: true, at: new Date().toISOString() }));
        return { ok: true, restarting: true };
      },
      askApp: async () => {
        askedGui = true;
        return { ok: true, restarting: true };
      },
    });
    stops.push(() => uHeadless.stop());
    expect(await uHeadless.start("local")).toEqual({ ok: true });
    await Bun.sleep(15);
    expect(ranSelf).toBe(true);
    expect(askedGui).toBe(false);
    expect(phases).toEqual(["downloading", "verifying", "waiting", "restarting"]);

    // Restart recovery: a new Updates instance at 0.1.242 on the same dataDir reads result.json and marks done
    const uRestarted = createUpdates({
      dataDir: dir,
      log: { append: () => ({}) } as any,
      release,
      sys: { ...realSys, sleep: async () => {} },
      self: {
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        how: "app",
        arch: "arm64",
        platform: "darwin",
        port: 7777,
        env: { DUCTER_SUPERVISOR: "launchd" },
      },
      name: () => "Home Mac",
      version: "0.1.242",
      autoEveryMs: 0,
      resultWatchMs: 0,
    });
    stops.push(() => uRestarted.stop());
    expect(uRestarted.view("local", "0.1.242", "app")).toMatchObject({ current: "0.1.242", available: false, phase: "done", from: "0.1.238", to: "0.1.242" });

    // When GUI app.json IS awake on the same dataDir, askApp is still preferred (D187)
    const dir2 = tmp();
    mkdirSync(join(dir2, "updates"), { recursive: true });
    writeFileSync(appFile(dir2), JSON.stringify({ current: "0.1.238", state: "uptodate", at: new Date().toISOString() }));
    let ranSelf2 = false;
    let askedGui2 = false;
    const uWithGui = createUpdates({
      dataDir: dir2,
      log: { append: () => ({}) } as any,
      release,
      sys: { ...realSys, sleep: async () => {} },
      self: {
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        how: "app",
        arch: "arm64",
        platform: "darwin",
        port: 7777,
        env: { DUCTER_SUPERVISOR: "launchd" },
      },
      name: () => "Home Mac",
      version: "0.1.238",
      autoEveryMs: 0,
      resultWatchMs: 0,
      run: async () => {
        ranSelf2 = true;
        return { ok: true, restarting: true };
      },
      askApp: async (i) => {
        askedGui2 = true;
        i.onPhase?.("downloading", 0);
        return { ok: true, restarting: true };
      },
    });
    stops.push(() => uWithGui.stop());
    expect(await uWithGui.start("local")).toEqual({ ok: true });
    expect(askedGui2).toBe(true);
    expect(ranSelf2).toBe(false);

    // Desktop Mac (neither launchd nor --headless) with GUI closed STILL returns app_closed
    const dir3 = tmp();
    const uDesktop = createUpdates({
      dataDir: dir3,
      log: { append: () => ({}) } as any,
      release,
      sys: { ...realSys, sleep: async () => {} },
      self: {
        execPath: "/Applications/Ducter.app/Contents/Helpers/ducter",
        how: "app",
        arch: "arm64",
        platform: "darwin",
        port: 7777,
        env: {},
      },
      name: () => "MacBook",
      version: "0.1.238",
      autoEveryMs: 0,
      resultWatchMs: 0,
    });
    stops.push(() => uDesktop.stop());
    expect(await uDesktop.start("local")).toMatchObject({ ok: false, reason: "app_closed" });
  });
});
