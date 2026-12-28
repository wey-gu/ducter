// Regression & /correct guard for Keep local-device pin drift:
// A scheduled Keep explicitly locked to the home computer (`computer: "local"`, `agent: "pi"`)
// via `keep_change` drifted to a remote worker when global `newTasks` pointed to that worker
// and an `avoid` placement rule existed for the home computer.
// Because `pinOf()` in `packages/core/src/loadout.ts` discarded `device === "local"` even for
// `{ kind: "none", device: "local" }`, every scheduled run dropped its home pin and drifted
// under `new_tasks` / `avoid`.
//
// Invariants enforced here:
//   1. `place: { kind: "none", device: "local" }` is an explicit home-computer pin (unlike
//      `{ kind: "none" }` which is auto), overriding `newTasks.where` and `avoid` placement rules.
//   2. `keep_change(computer: "local" | homeName | hostAlias, agent: "pi")` persists the pin and
//      keeps scheduled runs on the home computer (with `why.where.kind === "you"`, never `new_tasks`).
//   3. A pinned home computer never escapes to a worker (not when an agent is unavailable, not via
//      `keepForPartner` reserve routing).
//   4. Setting `computer: "auto"` clears `place.device` so `newTasks` / placement rules apply again.
//   5. Browser places with the legacy `"local"` schema default stay unpinned unless `bound` names it.
//   6. `resolvePlace({ kind: "none", device: "local" }, ...)` preserves `device: "local"`.
import { afterEach, describe, expect, test } from "bun:test";
import type { DeviceHarness, DeviceView, RuleView, Settings } from "@ducter/protocol";
import { createLoadout, pinOf } from "../src/loadout.ts";
import { createKeeps, registerKeepTools } from "../src/keeps.ts";
import { createMcpHub, type CoreMcpHub } from "../src/mcp.ts";
import { createRoutines } from "../src/routines.ts";
import { startCore } from "../src/core.ts";
import { createRunner } from "../../runner/src/runner.ts";
import { createFakeCore } from "../../runner/test/fake-core.ts";
import { resolvePlace } from "../../partner/src/place.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  const todo = stops.reverse();
  stops = [];
  for (const s of todo) await s();
});

const dh = (harness: string, o: Partial<DeviceHarness> = {}): DeviceHarness => ({
  harness,
  installed: true,
  loggedIn: true,
  canBePartner: harness !== "antigravity",
  ...o,
});

const AVOID_HOME: RuleView = {
  id: "rule_avoid_home",
  text: "活少放 Mac mini",
  harness: "",
  match: [],
  device: "Mac mini",
  where: { avoid: true },
  createdAt: "2026-12-16T00:00:00Z",
};

const WORKER_ID = "dev_win";
const WORKER_NAME = "Win Box";
const HOME_ALIAS = "home-mini";

const INCIDENT_SETTINGS: Pick<Settings, "brain" | "taskAccounts" | "newTasks"> = {
  brain: { harness: "claude-code", model: "opus" },
  taskAccounts: {},
  newTasks: { where: WORKER_ID, agent: "antigravity" },
};

function incidentDevices(o: { miniHarnesses?: DeviceHarness[]; workerHarnesses?: DeviceHarness[]; miniWeb?: DeviceView["abilities"]; workerWeb?: DeviceView["abilities"] } = {}): DeviceView[] {
  return [
    {
      id: "local",
      name: "Mac mini",
      kind: "mini",
      home: true,
      alwaysOn: true,
      state: "awake",
      abilities: o.miniWeb ?? [{ id: "web", state: "on", where: "ducter" }],
      harnesses: o.miniHarnesses ?? [dh("claude-code"), dh("codex"), dh("pi"), dh("antigravity")],
    },
    {
      id: WORKER_ID,
      name: WORKER_NAME,
      kind: "server",
      home: false,
      alwaysOn: true,
      state: "awake",
      abilities: o.workerWeb ?? [{ id: "web", state: "on", where: "chrome" }],
      harnesses: o.workerHarnesses ?? [dh("antigravity"), dh("codex"), dh("pi")],
    },
  ];
}

function makeLoadout(o: {
  devices?: DeviceView[];
  settings?: Pick<Settings, "brain" | "taskAccounts" | "newTasks">;
  rules?: RuleView[];
  reserve?: Parameters<typeof createLoadout>[0]["reserve"];
  limitsNow?: Parameters<typeof createLoadout>[0]["limitsNow"];
} = {}) {
  const devs = o.devices ?? incidentDevices();
  return createLoadout({
    log: { read: () => [] } as any,
    tasks: { list: () => [], get: () => undefined } as any,
    settings: { get: () => o.settings ?? INCIDENT_SETTINGS } as any,
    rules: { list: () => o.rules ?? [AVOID_HOME] } as any,
    devices: () => ({ frame: async () => ({ t: "devices" as const, devices: devs }) }) as any,
    ...(o.reserve ? { reserve: o.reserve } : {}),
    ...(o.limitsNow ? { limitsNow: o.limitsNow } : {}),
  });
}

describe("Keep local-device pin regression", () => {
  test("place { kind: 'none', device: 'local' } overrides newTasks.where (with and without avoid home rule)", async () => {
    for (const rules of [[], [AVOID_HOME]]) {
      const loadout = makeLoadout({ rules });

      // Keep locked to computer: "local", agent: "pi", unattended: true
      const withPi = await loadout.choose({
        title: "Daily midnight checklist sync",
        place: { kind: "none", device: "local" },
        harness: "pi",
        unattended: true,
      });
      expect(withPi).toBeDefined();
      expect("none" in withPi!).toBe(false);
      expect(withPi).toMatchObject({
        device: "local",
        deviceId: "local",
        home: true,
        harness: "pi",
        why: { where: { device: "Mac mini", kind: "you" } },
      });
      expect((withPi as any).why.where.ruleId).toBeUndefined();

      // Also when agent is "auto" (only computer: "local" locked): must stay on Mac mini, never drift to worker
      const autoAgent = await loadout.choose({
        title: "Daily midnight checklist sync",
        place: { kind: "none", device: "local" },
        unattended: true,
      });
      expect(autoAgent).toBeDefined();
      expect("none" in autoAgent!).toBe(false);
      expect(autoAgent).toMatchObject({
        device: "local",
        deviceId: "local",
        home: true,
        why: { where: { device: "Mac mini", kind: "you" } },
      });
    }
  });

  test("unpinned place { kind: 'none' } (computer: 'auto') still follows newTasks.where and avoid rules", async () => {
    const loadout = makeLoadout();
    const auto = await loadout.choose({
      title: "Routine check",
      place: { kind: "none" },
      harness: "pi",
      unattended: true,
    });
    expect(auto).toBeDefined();
    expect("none" in auto!).toBe(false);
    expect(auto).toMatchObject({
      device: WORKER_NAME,
      deviceId: WORKER_ID,
      home: false,
      harness: "pi",
    });
  });

  test("pinned local computer never escapes to worker when requested agent or all agents are blocked on Mac mini", async () => {
    // pi is signed out on Mac mini, available on worker -> must stay on Mac mini (another local agent), never drift to worker
    const localFallback = makeLoadout({
      devices: incidentDevices({
        miniHarnesses: [dh("claude-code"), dh("pi", { loggedIn: false })],
        workerHarnesses: [dh("pi"), dh("antigravity")],
      }),
    });
    const pick = await localFallback.choose({
      title: "Daily midnight checklist sync",
      place: { kind: "none", device: "local" },
      harness: "pi",
      unattended: true,
    });
    expect(pick).toMatchObject({
      device: "local",
      deviceId: "local",
      home: true,
      harness: "claude-code",
    });

    // No agent available on Mac mini at all -> must refuse naming Mac mini, never escape to worker
    const noneLocal = makeLoadout({
      devices: incidentDevices({
        miniHarnesses: [dh("pi", { loggedIn: false })],
        workerHarnesses: [dh("pi"), dh("antigravity")],
      }),
    });
    const refused = await noneLocal.choose({
      title: "Daily midnight checklist sync",
      place: { kind: "none", device: "local" },
      harness: "pi",
      unattended: true,
    });
    expect(refused && "none" in refused).toBe(true);
    expect((refused as { none: string }).none).toContain("Mac mini can't take this task");
  });

  test("keepForPartner reserve routing never moves a local-pinned place off Mac mini", async () => {
    const loadout = makeLoadout({
      settings: { brain: { harness: "claude-code", model: "opus" }, taskAccounts: {} },
      rules: [],
      reserve: () => ({ harness: "claude-code", usage: { windows: [{ label: "5h", used: 0.96 }] } }),
      limitsNow: () => [],
      devices: incidentDevices({
        miniHarnesses: [dh("claude-code", { account: "acct-home", billing: "plan" })],
        workerHarnesses: [dh("claude-code", { account: "acct-worker", billing: "plan" })],
      }),
    });
    const pick = await loadout.choose({
      title: "Home-pinned task",
      place: { kind: "none", device: "local" },
      harness: "claude-code",
      unattended: true,
    });
    expect(pick).toMatchObject({
      device: "local",
      deviceId: "local",
      home: true,
      harness: "claude-code",
    });
  });

  test("browser place with legacy 'local' default stays unpinned, while bound.named: 'local' pins to Mac mini", async () => {
    const loadout = makeLoadout({ rules: [] });
    // Unpinned browser place (resolvePlace stamps device: "local" by default): signed-in work still routes to worker Chrome (D157 W2)
    const webDefault = await loadout.choose({
      title: "Check online orders",
      place: { kind: "browser", device: "local", profile: "default" },
      needs: { browse: true, signedIn: true, site: "example.com" },
    });
    expect(webDefault).toMatchObject({
      device: WORKER_NAME,
      deviceId: WORKER_ID,
      uses: "chrome",
    });

    // Explicitly bound to home computer via D477 `where: { on: "Mac mini" }` -> pinned to Mac mini even against signedIn Chrome + newTasks.where
    const webPinned = await loadout.choose({
      title: "Check online orders on Mac mini",
      place: { kind: "browser", device: "local", profile: "default" },
      needs: { browse: true, signedIn: true, site: "example.com" },
      bound: { named: "local" },
    });
    expect(webPinned).toMatchObject({
      device: "local",
      deviceId: "local",
      home: true,
    });
  });

  test("resolvePlace preserves explicit { kind: 'none', device: 'local' }", () => {
    const fs = { isDir: () => false, isRepo: () => false, home: "/Users/demo" };
    expect(resolvePlace({ kind: "none", device: "local" }, ["Read local file"], [], fs)).toEqual({
      kind: "none",
      device: "local",
    });
    expect(resolvePlace({ kind: "none" }, ["Write a summary"], [], fs)).toEqual({
      kind: "none",
    });
  });

  test("a repository known from an earlier task is named with the computer it is on", () => {
    const fs = { isDir: () => false, isRepo: () => false, home: "/Users/demo" };
    const known = [{ place: { kind: "repo", repoPath: "/Users/demo/dev/kettle", device: "dev-mac" } }] as never;
    expect(resolvePlace(undefined, ["Fix the tests in kettle"], known, fs)).toEqual({ kind: "repo", device: "dev-mac", repoPath: "/Users/demo/dev/kettle" });
  });

  test("end-to-end Keep flow: keep_change(computer: 'local', agent: 'pi') -> routine firing -> runner.openTask lands on Mac mini with pi", async () => {
    const t = tempDir();
    stops.push(() => {
      try {
        t.cleanup();
      } catch {
        // Windows SQLite WAL handles may linger briefly until process exit
      }
    });
    const fake = createFakeCore(t.dir);
    const loadout = createLoadout({
      log: fake.log,
      tasks: fake.tasks as any,
      settings: { get: () => INCIDENT_SETTINGS } as any,
      rules: { list: () => [AVOID_HOME] } as any,
      devices: () => ({ frame: async () => ({ t: "devices" as const, devices: incidentDevices() }) }) as any,
    });

    const workers = {
      list: () => [{ id: WORKER_ID, name: WORKER_NAME, online: true, asleep: false }],
      link: (id: string) => (id === WORKER_ID ? { id, name: WORKER_NAME, online: () => true } : undefined),
    };
    const runner = createRunner(
      { ...fake, bodies: loadout, workers } as any,
      {
        harness: {
          start: async () => ({
            id: "fake-session",
            send: async () => {},
            interrupt: async () => {},
            stop: async () => {},
          }),
          available: async () => [],
        } as any,
      },
    );
    stops.push(() => runner.stop());

    const stubWaiters = {
      views: () => [],
      arm: () => ({ waiterId: "w_stub" }),
      cancel: () => true,
      dryRun: async () => ({ ok: true, summary: "" }),
      stop: () => {},
    } as any;
    const stubLoops = {
      all: () => [],
      get: () => undefined,
      schedule: () => false,
      setUntil: () => {},
    } as any;
    const routines = createRoutines({
      log: fake.log,
      tasks: fake.tasks as any,
      waiters: stubWaiters,
      persona: "partner_2",
      runner: () => runner,
    });
    stops.push(() => routines.stop());

    const keeps = createKeeps({
      dataDir: t.dir,
      log: fake.log,
      tasks: fake.tasks as any,
      persona: () => "partner_2",
      loops: stubLoops,
      routines,
      ongoing: () => undefined,
      helperTasks: () => [],
      helperWeek: () => 0,
      deviceName: (dev) => (dev === "local" ? "Mac mini" : dev === WORKER_ID ? WORKER_NAME : undefined),
    });
    stops.push(() => keeps.stop());

    const mcp = createMcpHub({ secret: "test" });
    registerKeepTools(
      mcp,
      keeps,
      () => "partner_2",
      (name) => {
        const low = name.trim().toLowerCase();
        if (low === "local" || low === "mac mini" || low === HOME_ALIAS) return "local";
        if (low === WORKER_NAME.toLowerCase() || low === WORKER_ID) return WORKER_ID;
        return undefined;
      },
    );

    const made = await keeps.make({
      title: "Daily midnight checklist sync",
      said: "Sync local checklist every midnight",
      brief: "Read Mac mini local data.json and sync checklist.",
      wake: { at: { kind: "time", every: "day", time: "00:00", zone: "personal", tz: "Asia/Shanghai" } },
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;

    const changed = (await mcp.call(
      { role: "partner" },
      "keep_change",
      { id: made.keep.keepId, computer: "local", agent: "pi" },
    )) as { ok: boolean; error?: string };
    expect(changed.ok).toBe(true);

    const routineId = (made.keep.from as { routineId: string }).routineId;
    expect(routines.get(routineId)?.place).toEqual({ kind: "none", device: "local" });
    expect(routines.get(routineId)?.harness).toBe("pi");

    // Fire a scheduled round and wait for task_open + body_selected
    expect(routines.runNow(routineId)).toBe(true);
    for (let i = 0; i < 100; i++) {
      if (fake.log.read({ kinds: ["body_selected"], limit: 10 }).length > 0) break;
      await Bun.sleep(10);
    }

    const opens = fake.log.read({ kinds: ["task_open"], limit: 10 });
    const bodies = fake.log.read({ kinds: ["body_selected"], limit: 10 });
    expect(opens).toHaveLength(1);
    expect(bodies).toHaveLength(1);

    const openBody = opens[0]!.body as any;
    const selectedBody = bodies[0]!.body as any;
    expect(openBody.place).toMatchObject({ kind: "none", device: "local" });
    expect(openBody.harness).toBe("pi");
    expect(selectedBody.harness).toBe("pi");
    expect(selectedBody.why.where).toMatchObject({ device: "Mac mini", kind: "you" });
    expect(selectedBody.why.where.ruleId).toBeUndefined();
  });

  test("pinOf covers all Place kinds and bound fallback", () => {
    expect(pinOf({ kind: "none", device: "local" })).toBe("local");
    expect(pinOf({ kind: "none", device: "  local  " })).toBe("local");
    expect(pinOf({ kind: "none", device: WORKER_ID })).toBe(WORKER_ID);
    expect(pinOf({ kind: "none" })).toBeUndefined();
    expect(pinOf({ kind: "none" }, { named: "local" })).toBe("local");
    expect(pinOf({ kind: "browser", device: "local", profile: "default" })).toBeUndefined();
    expect(pinOf({ kind: "browser", device: "local", profile: "default" }, { named: "local" })).toBe("local");
    expect(pinOf({ kind: "browser", device: "LOCAL", profile: "default" })).toBeUndefined();
    expect(pinOf({ kind: "none", device: WORKER_ID }, { only: "local" })).toBe("local");
    expect(pinOf({ kind: "browser", device: WORKER_ID, profile: "default" })).toBe(WORKER_ID);
    expect(pinOf({ kind: "repo", device: "local", repoPath: "/r/a" }, { named: "local" })).toBeUndefined();
    expect(pinOf({ kind: "folder", device: "local", path: "/a" }, { only: "local" })).toBeUndefined();
  });

  test("core keep_change normalizes home name, host alias, and case-insensitive local to 'local'", async () => {
    const t = tempDir();
    const core = startCore({
      dataDir: t.dir,
      port: 0,
      push: false,
      batchMs: 5,
      hostAliases: [HOME_ALIAS],
      deviceProbes: {
        cua: async () => ({ missing: "test" }),
        harnesses: async () => [dh("pi"), dh("claude-code")],
        kind: async () => "mini",
      },
    });
    stops.push(async () => {
      await core.stop();
      try {
        t.cleanup();
      } catch {
        // Windows SQLite WAL handle cleanup
      }
    });

    const made = await core.keeps!.make({
      title: "Checklist sync",
      said: "Sync local checklist every midnight",
      brief: "Sync local checklist.",
      wake: { at: { kind: "time", every: "day", time: "00:00", zone: "personal", tz: "Asia/Shanghai" } },
    });
    expect(made.ok).toBe(true);
    if (!made.ok) return;

    // Their own message asks for it: from any other turn another computer is a card (D1221).
    (core.mcp as CoreMcpHub).setTurnPersonSaid("", true);
    const r1 = (await core.mcp.call({ role: "partner" }, "keep_change", { id: made.keep.keepId, computer: HOME_ALIAS, agent: "pi" })) as { ok: boolean; error?: string };
    expect(r1.ok).toBe(true);
    const routineId = (made.keep.from as { routineId: string }).routineId;
    expect(core.work.routines.get(routineId)?.place).toEqual({ kind: "none", device: "local" });

    const r2 = (await core.mcp.call({ role: "partner" }, "keep_change", { id: made.keep.keepId, computer: "auto" })) as { ok: boolean };
    expect(r2.ok).toBe(true);
    expect(core.work.routines.get(routineId)?.place).toEqual({ kind: "none" });

    const r3 = (await core.mcp.call({ role: "partner" }, "keep_change", { id: made.keep.keepId, computer: " LOCAL " })) as { ok: boolean };
    expect(r3.ok).toBe(true);
    expect(core.work.routines.get(routineId)?.place).toEqual({ kind: "none", device: "local" });
  });
});
