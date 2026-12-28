// D1218 (issue #972): 用它做事 / Use it for tasks on one computer. Kikko's setup with made-up names:
// Ducter on a server (hel), a MacBook with the person's Chrome; Claude Code on both, off on the
// MacBook. Every door that picks an agent for a computer leaves it out there, and only there; when
// nobody is left, the person hears the true reason and where to change it. Fakes only.
import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bodies, DeviceHarness, DeviceView, Settings } from "@ducter/protocol";
import type { Runner } from "@ducter/protocol/src/internal.ts";
import { refusalLine } from "@ducter/protocol/src/refusal.ts";
import { autoWhere } from "../src/auto-where.ts";
import { blockOf, chooseBody, computersOf, fwCandidates, smartestFor } from "../src/candidates.ts";
import { FakeClock } from "../src/clock.ts";
import { pickLooker } from "../src/fresh-look.ts";
import { createLimitWaits } from "../src/limits.ts";
import { createLoadout, registerRuleTools } from "../src/loadout.ts";
import { openLog } from "../src/log.ts";
import { createMcpHub } from "../src/mcp.ts";
import { openPushStore } from "../src/push.ts";
import { createRegistry } from "../src/registry.ts";
import { openRules } from "../src/rules.ts";
import { openSettings } from "../src/settings.ts";
import { createWork } from "../src/work.ts";
import { tempDir, tick } from "./helpers.ts";

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const f of cleanup.splice(0).reverse()) f();
});

const h = (harness: string, more: Partial<DeviceHarness> = {}): DeviceHarness => ({ harness, installed: true, loggedIn: true, canBePartner: true, ...more });
const dv = (id: string, name: string, more: Partial<DeviceView>): DeviceView =>
  ({ id, name, kind: "laptop", home: id === "local", state: "awake", platform: "darwin-arm64", abilities: [{ id: "web", state: "on", where: "chrome" }], harnesses: [h("claude-code"), h("codex")], ...more }) as DeviceView;
const hel = (hs = [h("claude-code"), h("codex")], more: Partial<DeviceView> = {}) => dv("local", "hel", { kind: "server", platform: "linux-x64", abilities: [{ id: "web", state: "on", where: "ducter" }], harnesses: hs, ...more });
const mac = (hs = [h("claude-code"), h("codex")], more: Partial<DeviceView> = {}) => dv("dev_mac", "MacBook", { harnesses: hs, ...more });

/** A server that doesn't browse: only the MacBook can do work on web pages. */
const bare = () => hel(undefined, { abilities: [] });

const OFF_MAC: Settings["taskAccounts"] = { "claude-code": { enabled: true, on: { dev_mac: false } } };
const BOTH_OFF_MAC: Settings["taskAccounts"] = { ...OFF_MAC, codex: { enabled: true, on: { dev_mac: false } } };
const set = (taskAccounts: Settings["taskAccounts"], more: object = {}) => ({ brain: { harness: "claude-code" as const }, taskAccounts, ...more });
const CHROME = { signedIn: true, browse: true, site: "shop.example.test" } as const;

function lo(devices: DeviceView[], accounts: Settings["taskAccounts"], o: { log?: any; tasks?: any } = {}) {
  return createLoadout({
    log: o.log ?? ({ read: () => [] } as any),
    tasks: o.tasks ?? ({ list: () => [], get: () => undefined } as any),
    settings: { get: () => set(accounts) } as any,
    rules: { list: () => [] } as any,
    devices: () => ({ frame: async () => ({ t: "devices" as const, devices }) }) as any,
  });
}

// ---------- kept ----------

function store(json?: object, computers: () => string[] | undefined = () => ["local", "dev_mac"]) {
  const t = tempDir();
  if (json) writeFileSync(join(t.dir, "settings.json"), JSON.stringify(json));
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default" });
  cleanup.push(t.cleanup, () => log.close());
  const open = () => openSettings({ dataDir: t.dir, log, push: openPushStore(t.dir), persona: { id: "default", name: "Ducter", identity: "x" }, memoryPinnedOff: true, taskComputers: computers });
  return { s: open(), open, file: () => JSON.parse(readFileSync(join(t.dir, "settings.json"), "utf8")) };
}

test("kept per computer by the home, read back after a restart; an old file means what it meant", () => {
  const { s, open, file } = store({ taskAccounts: { codex: { enabled: false } } });
  expect(s.get().taskAccounts).toEqual({ codex: { enabled: false } });
  expect(blockOf(h("codex"), s.get(), "dev_mac")).toBe("off");
  expect(s.set({ taskAccounts: { "claude-code": { on: { dev_mac: false } } } })).toEqual(["taskAccounts"]);
  // Turning codex on for the MacBook only: it stays off on hel.
  expect(s.set({ taskAccounts: { codex: { on: { dev_mac: true } } } })).toEqual(["taskAccounts"]);
  const want = { codex: { enabled: false, on: { dev_mac: true } }, "claude-code": { enabled: true, on: { dev_mac: false } } };
  expect(file().taskAccounts).toEqual(want);
  expect(open().get().taskAccounts).toEqual(want as any);
  // The same again changes nothing, and an older client's echo of every account neither.
  expect(s.set({ taskAccounts: { "claude-code": { on: { dev_mac: false } } } })).toEqual([]);
  expect(s.set({ taskAccounts: { "claude-code": { enabled: true }, codex: { enabled: false } } })).toEqual([]);
  expect(s.set({ taskAccounts: { "claude-code": { enabled: true, everywhere: true } } })).toEqual(["taskAccounts"]);
  expect(s.get().taskAccounts?.["claude-code"]).toEqual({ enabled: true });
});

test("a removed computer is forgotten at the next change; nobody known yet forgets nothing", () => {
  let known: string[] | undefined;
  const { s } = store({ taskAccounts: { codex: { enabled: true, on: { dev_old: false } } } }, () => known);
  s.set({ taskAccounts: { codex: { on: { dev_mac: false } } } });
  expect(s.get().taskAccounts?.codex).toEqual({ enabled: true, on: { dev_old: false, dev_mac: false } });
  known = ["local", "dev_mac", "dev_box"];
  s.set({ taskAccounts: { codex: { on: { dev_box: false } } } });
  expect(s.get().taskAccounts?.codex).toEqual({ enabled: true, on: { dev_mac: false, dev_box: false } });
});

test("an extra account's switch is kept (it was dropped: only an agent's own id was read)", () => {
  const { s } = store();
  expect(s.set({ taskAccounts: { "claude-code@2": { enabled: false, everywhere: true } } as any })).toEqual(["taskAccounts"]);
  expect(blockOf(h("claude-code", { slot: 2 }), s.get(), "local")).toBe("off");
  expect(blockOf(h("claude-code"), s.get(), "local")).toBeUndefined();
  expect(s.set({ taskAccounts: { "nope@2": { enabled: false }, "pi@2": { enabled: false } } as any })).toEqual([]);
});

// ---------- every door ----------

test("a task that needs the MacBook's Chrome: the other agent there; anywhere else, Claude Code as before", async () => {
  const l = lo([bare(), mac()], OFF_MAC);
  expect(await l.choose({ title: "看看订单", needs: CHROME })).toMatchObject({ harness: "codex", deviceId: "dev_mac" });
  expect(await l.choose({ title: "Fix CI" })).toMatchObject({ harness: "claude-code", deviceId: "local" });
  // The person named the MacBook; the partner's own pin of Claude Code there moves, and says why.
  expect(await l.choose({ title: "x", place: { kind: "none", device: "MacBook" } })).toMatchObject({ harness: "codex", deviceId: "dev_mac" });
  expect(await l.choose({ title: "看看订单", needs: CHROME, harness: "claude-code" })).toMatchObject({ harness: "codex", deviceId: "dev_mac", why: { kind: "unavailable", from: "claude-code", blocked: "off" } });
  // The person's own pick is never moved in silence: the one line names the computer.
  expect(await l.choose({ title: "看看订单", needs: CHROME, harness: "claude-code", by: "you" })).toEqual({ none: expect.stringContaining("Use it for tasks is off for it on MacBook") });
});

test("a rule, New tasks start and a partner's own default are preferences: none gets past it", () => {
  const comps = computersOf([bare(), mac()]);
  const base = { work: { title: "看看订单", kind: "errand" as const }, computers: comps, needs: CHROME };
  const rule = { id: "r1", text: "跑腿 → Claude Code", harness: "claude-code", match: [], kinds: ["errand"], createdAt: "" } as any;
  expect(chooseBody({ ...base, settings: set(OFF_MAC), rules: [rule] })).toMatchObject({ harness: "codex", why: { blocked: "off" } });
  expect(chooseBody({ ...base, settings: set(OFF_MAC, { newTasks: { where: "dev_mac", agent: "claude-code" } }), rules: [] })).toMatchObject({ harness: "codex", deviceId: "dev_mac" });
  expect(chooseBody({ ...base, settings: set(OFF_MAC), rules: [], partner: { name: "Mo", agent: "claude-code" } })).toMatchObject({ harness: "codex" });
});

test("Switch who does it and a retry: greyed on the MacBook only; the retry there never lands on it", () => {
  const comps = computersOf([hel([h("codex")]), mac()]);
  const inp = { work: { title: "x" }, computers: comps, settings: set(OFF_MAC), rules: [], every: true as const };
  const at = (rows: ReturnType<typeof fwCandidates>, d: string) => rows.filter((c) => c.harness === "claude-code" && c.device === d).map((c) => c.blocked);
  expect(at(fwCandidates(inp), "dev_mac")).toEqual(["off"]);
  expect(at(fwCandidates({ ...inp, computers: computersOf([hel(), mac()]) }), "local").every((b) => !b)).toBe(true);
  const cur = { harness: "deepseek-harness", device: "dev_mac" };
  expect(smartestFor({ ...inp, current: cur })?.harness).toBe("codex");
  expect(smartestFor({ ...inp, settings: set(BOTH_OFF_MAC), current: cur })).toBeUndefined();
});

test("an extra account goes with its agent: Claude Code off on the home is every Claude Code account there", () => {
  const comps = computersOf([hel([h("claude-code"), h("codex")], { accounts: [h("claude-code", { slot: 2, allowance: { left: 1 } })] } as any), mac()]);
  const p = chooseBody({ work: { title: "x" }, computers: comps, pinDevice: "hel", settings: set({ "claude-code": { enabled: true, on: { local: false } } }), rules: [] });
  expect(p).toMatchObject({ harness: "codex", deviceId: "local" });
});

test("an Auto's file that asks for it there: another agent there, said once", () => {
  const comps = computersOf([hel(), mac()]);
  const o = { title: "Orders", lang: "en", settings: set(OFF_MAC) };
  expect(autoWhere({ computer: "MacBook", agent: "claude-code" }, comps, o)).toEqual({ device: "dev_mac", deviceName: "MacBook", said: expect.stringContaining("is turned off for tasks there") });
  expect(autoWhere({ computer: "hel", agent: "claude-code" }, comps, o)).toEqual({ device: "local", deviceName: "hel", harness: "claude-code" });
});

test("the look at a result runs on the home: never by an agent switched off there", () => {
  const home = [h("claude-code"), h("codex")];
  const off = (x: string) => x === "codex";
  expect(pickLooker("claude-code", home, [], off)?.harness).toBe("claude-code");
  expect(pickLooker("codex", home, [], off)?.harness).toBe("claude-code");
  expect(pickLooker("codex", home, [], () => true)).toBeUndefined();
});

function running(devices: DeviceView[], accounts: Settings["taskAccounts"], o: { harness?: string; device?: string } = {}) {
  const t = tempDir();
  const clock = new FakeClock(Date.parse("2026-12-28T06:00:00Z"));
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default", clock });
  const tasks = createRegistry(log, clock);
  log.append({ stream: "task:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "看看订单", project: "", place: { kind: "none", device: o.device ?? "local" }, harness: o.harness ?? "claude-code", ...(o.harness ? {} : { model: "opus" }), brief: "List my orders." } as never });
  tasks.setState("t1", "working", "hot");
  const moves: unknown[][] = [];
  const runner = { moveTask: async (...a: unknown[]) => (moves.push(a), { ok: true }), switchBody: async (...a: unknown[]) => (moves.push(a), { ok: true }) } as unknown as Runner;
  const loadout = lo(devices, accounts, { log, tasks });
  cleanup.push(t.cleanup, () => log.close());
  return { log, tasks, clock, moves, runner, loadout };
}

test("a sign-in only the MacBook's Chrome has: the task goes there with an agent that is on; with none, it stays", async () => {
  const s = running([hel([h("claude-code")]), mac()], OFF_MAC);
  const r = await s.loadout.signInElsewhere("t1", "shop.example.test", s.runner);
  await (r as { move(): Promise<unknown> }).move();
  expect(s.moves[0]![2]).toBe("codex");
  // Nobody may work there: not offered, asleep or awake; the sign-in stays where the task is.
  for (const state of ["awake", "asleep"] as const) {
    const n = running([hel([h("claude-code")]), mac(undefined, { state })], BOTH_OFF_MAC);
    expect(await n.loadout.signInElsewhere("t1", "shop.example.test", n.runner)).toBeUndefined();
  }
  // Another Mac that may take it is not hidden behind the one that may not.
  const two = running([hel([h("claude-code")]), mac(), dv("dev_mini", "Mac mini", { kind: "mini" })], BOTH_OFF_MAC);
  expect(await two.loadout.signInElsewhere("t1", "shop.example.test", two.runner)).toMatchObject({ to: "Mac mini" });
});

test("a move or a switch onto it there is refused; the task already there goes on", async () => {
  const s = running([hel(), mac()], OFF_MAC);
  expect(await s.loadout.switchTask("t1", "claude-code", undefined, s.runner, "MacBook")).toMatchObject({ ok: false, refusal: { code: "agent_not_there", facts: { device: "MacBook", blocked: "off" } } });
  expect(s.moves).toEqual([]);
  // Working on the MacBook since before the switch: it stays the one doing it, greyed for the next move.
  const there = running([hel(), mac()], OFF_MAC, { device: "dev_mac" });
  const rows = await there.loadout.candidates("t1");
  expect(rows[0]).toMatchObject({ harness: "claude-code", device: "dev_mac", current: true, blocked: "off" });
  expect(there.tasks.get("t1")).toMatchObject({ attention: "working", harness: "claude-code" });
});

test("at a usage limit: never to an agent off there, nor to its other account there", async () => {
  const rig = (accounts: Settings["taskAccounts"], devices: DeviceView[], device: string) => {
    const s = running(devices, accounts, { harness: "codex", device });
    const moved: unknown[] = [];
    const runner = { ...s.runner, switchAccount: async (...a: unknown[]) => (moved.push(a), { ok: true }) } as unknown as Runner;
    const work = createWork({ log: s.log, tasks: s.tasks, mcp: createMcpHub({ secret: "s" }), runner: () => runner, clock: s.clock, persona: "default", minEveryMs: 1000, restartLookMs: 10 });
    const limits = createLimitWaits({ log: s.log, tasks: s.tasks, waiters: work.waiters, loadout: s.loadout, settings: { get: () => ({ ...set(accounts), limitHandoff: true }) as unknown as Settings }, runner: () => runner, clock: s.clock, homeAgents: () => [h("codex"), h("codex", { slot: 2 })] });
    cleanup.push(() => work.stop(), () => limits.stop());
    s.log.append({ stream: "task:t1", origin: "task", kind: "task_event", body: { taskId: "t1", role: "system", from: "runner", text: "usage limit", raw: { limit: { harness: "codex", failure: "quota", source: "none" } } } });
    return { s, moved, waits: () => s.log.read({ kinds: ["waiter"], limit: 100 }).filter((e) => (e.body as Bodies["waiter"]).limit).length };
  };
  const flush = async () => {
    for (let i = 0; i < 30; i++) await tick();
  };
  // On the MacBook, Claude Code off there: it waits for the reset rather than hand it over.
  const a = rig(OFF_MAC, [hel(), mac()], "dev_mac");
  await flush();
  expect(a.s.moves).toEqual([]);
  expect(a.waits()).toBe(1);
  // With it on, Claude Code takes it (the same rig).
  const b = rig({}, [hel(), mac()], "dev_mac");
  await flush();
  expect(b.s.moves[0]!.slice(0, 2)).toEqual(["t1", "claude-code"]);
  // Codex off on the home while its task runs: its second account there doesn't take it either.
  const c = rig({ codex: { enabled: true, on: { local: false } }, "claude-code": { enabled: false } }, [hel(), mac()], "local");
  await flush();
  expect(c.moved).toEqual([]);
});

// ---------- nobody left ----------

test("nothing left that may do it there: the true reason and where to change it, in both languages", async () => {
  const r = (await lo([bare(), mac()], BOTH_OFF_MAC).choose({ title: "看看订单", needs: CHROME })) as { none: string; said: any };
  // hel's own shortfall isn't told as the reason: the one thing to change is.
  const seen = r.none.replace(/\s*Tell the user\b[\s\S]*$/, "");
  expect(seen).toBe("no AI agent can take this task right now: Use it for tasks is off on MacBook for Claude Code and Codex, which can work on web pages; turn it back on in Settings › Your devices › MacBook.");
  const plain = (x: string) => x.replaceAll("\u2060", "").replaceAll("\u00a0", " ");
  expect(plain(refusalLine("en", r.said))).toBe("No AI agent can take this task right now: Use it for tasks is off on MacBook for Claude Code and Codex, which can work on web pages; turn it back on in Settings › Your devices › MacBook.");
  expect(plain(refusalLine("zh", r.said))).toBe("现在没有 AI agent 能接这件事：Claude Code 和 Codex 可以做网页上的事，但在 MacBook 上「用它做事」关着；在 设置 › 你的设备 › MacBook 里打开就行。");
  // The computer the person named: the same.
  const pin = (await lo([hel(), mac()], BOTH_OFF_MAC).choose({ title: "x", place: { kind: "none", device: "MacBook" } })) as { none: string; said: any };
  expect(pin.none).toContain("Use it for tasks is off on MacBook for Claude Code and Codex, which could take it; turn it back on in Settings › Your devices › MacBook.");
  expect(plain(refusalLine("en", pin.said))).toStartWith("MacBook can't take this task: Use it for tasks is off on MacBook");
  // Work in a Mac app, with pi off everywhere too: the MacBook's card has every one of those switches.
  const app = (await lo([hel(), mac([h("claude-code"), h("codex"), h("pi", { allowance: { left: 0.9 } })])], { ...BOTH_OFF_MAC, pi: { enabled: false } }).choose({ title: "x", needs: { app: "Keynote" } })) as { none: string };
  expect(app.none).toContain("in Settings › Your devices › MacBook.");
  // Where the home browses itself, the work goes there instead of being refused.
  expect(await lo([hel(), mac()], BOTH_OFF_MAC).choose({ title: "看看订单", needs: CHROME })).toMatchObject({ deviceId: "local" });
  // Off everywhere: the partner's list, as before.
  const all = (await lo([hel(), mac()], { "claude-code": { enabled: false }, codex: { enabled: false } }).choose({ title: "x" })) as { none: string };
  expect(all.none).toContain("Settings › Partner.");
});

// ---------- by talk ----------

test("“MacBook 上别用 Claude Code”: rule_save's agent, computer and never, with no kind of work, is this switch", async () => {
  const t = tempDir();
  cleanup.push(t.cleanup);
  const rules = openRules(t.dir);
  const { s } = store();
  const mcp = createMcpHub({ secret: "s" });
  registerRuleTools(mcp, rules, { computers: () => [{ id: "local", name: "hel", home: true }, { id: "dev_mac", name: "MacBook", home: false }], settings: s });
  const call = (a: object) => mcp.call({ role: "partner" } as never, "rule_save", a as never) as Promise<any>;
  const r = await call({ text: "MacBook 上不用 Claude Code", harness: "claude-code", device: "macbook", never: true });
  expect(r).toMatchObject({ ok: true, note: expect.stringContaining("MacBook") });
  expect(s.get().taskAccounts).toEqual({ "claude-code": { enabled: true, on: { dev_mac: false } } });
  expect(rules.list()).toEqual([]);
  // Said back.
  expect(await call({ text: "MacBook 上可以用 Claude Code", harness: "claude-code", device: "MacBook", never: false })).toMatchObject({ ok: true });
  expect(s.get().taskAccounts?.["claude-code"]).toEqual({ enabled: true });
  // One kind of work stays a rule, and an unknown computer is said.
  expect(await call({ text: "跑腿 → 不用 Claude Code", harness: "claude-code", device: "MacBook", never: true, kind: ["errand"] })).toMatchObject({ ok: true, rule: { never: true } });
  expect(await call({ text: "x", harness: "claude-code", device: "nowhere", never: true })).toMatchObject({ ok: false });
});
