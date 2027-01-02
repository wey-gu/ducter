// D1321: an agent's session opens without waiting for the home. Found on the author's home (2027-01-01/02):
// Codex won't open a session until Ducter's own server has said hello and listed its tools, and both
// were asked of the home, whose one thread stood still for up to a minute at a time. Opens took one to two minutes
// on every computer at once, and before that a first try failed at 30 s and the whole start began anew.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createMcpHub } from "../../core/src/mcp.ts";
import type { HarnessSession, OwnTools, SessionSpec } from "@ducter/protocol/src/internal.ts";
import { startHolder, type Holder } from "../src/holder.ts";
import { createHolders, type Holders } from "../src/holders.ts";
import { createHomeSessions } from "../src/home-sessions.ts";
import { createRunner, registerTaskTools } from "../src/index.ts";
import { remoteOps } from "../src/remote.ts";
import { openToolsDoor } from "../src/tools-door.ts";
import { createFakeCore } from "./fake-core.ts";

let dir: string;
let ends: (() => unknown)[];
let patience: number; // how long the fake agent gives Ducter's tools
beforeEach(() => ((patience = 4000), (dir = mkdtempSync(join(tmpdir(), "ducter-open-fast-"))), (ends = [])));
afterEach(async () => {
  for (const end of ends.reverse()) await end();
  rmSync(dir, { recursive: true, force: true });
});

/** A home whose thread can be held: what is asked meanwhile waits until it is let go. */
function home() {
  const hub = createMcpHub({ secret: "s" });
  hub.register("task", "report_to_main", "Say how it went.", { type: "object", properties: { summary: { type: "string" } } }, async () => ({ ok: true }));
  hub.allRegistered();
  hub.register("partner", "only_partner", "Not a task's.", { type: "object" }, async () => "");
  let free: Promise<void> = Promise.resolve();
  let release = () => {};
  const asked: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      const body = req.method === "POST" ? await req.text() : undefined;
      asked.push(body ? String(JSON.parse(body).method) : req.method);
      await free;
      return hub.handle(new Request(req.url, { method: req.method, headers: req.headers, ...(body === undefined ? {} : { body }) }));
    },
  });
  hub.setPort(server.port!);
  ends.push(() => (release(), server.stop(true)));
  return { hub, asked, url: `http://127.0.0.1:${server.port}`, hold: () => void (free = new Promise((r) => (release = r))), release: () => release() };
}

const HELLO = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake", version: "1" } };
type Way = { url: string; headers: Record<string, string> };
const post = (to: Way, method: string, params?: object, id: number | undefined = 1) =>
  fetch(to.url, { method: "POST", headers: { ...to.headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) }) });
/** What Codex does before it says a session is open, with a server it requires. */
async function handshake(to: Way): Promise<string[]> {
  await (await post(to, "initialize", HELLO)).json();
  await (await post(to, "notifications/initialized", undefined, undefined)).text();
  await (await fetch(to.url, { headers: { ...to.headers, Accept: "text/event-stream" } })).text();
  return ((await (await post(to, "tools/list", {}, 2)).json()) as any).result.tools.map((t: any) => t.name);
}
const within = <T>(p: Promise<T>, ms = 4000) => Promise.race([p, Bun.sleep(ms).then(() => "it waited for the home" as const)]);

test("the computer's own door says hello and lists the tools while the home stands still; a call waits for it", async () => {
  const h = home();
  const door = openToolsDoor({ home: () => h.url, deviceToken: () => "" });
  ends.push(door.stop);
  const cfg = h.hub.configFor({ taskId: "t1" });
  const held = door.holds(cfg.headers.Authorization!, h.hub.listingFor({ taskId: "t1" }));
  const to = { url: `${door.base}/mcp`, headers: cfg.headers };
  h.hold();
  expect(await within(handshake(to))).toEqual(["report_to_main"]);
  expect(h.asked).toEqual([]);
  const call = post(to, "tools/call", { name: "report_to_main", arguments: {} }, 3).then((r) => r.json());
  while (!h.asked.length) await Bun.sleep(1);
  h.release();
  expect(((await call) as any).result.content[0].text).toBe('{"ok":true}');
  held.end();
});

test("what the door answers is what the home would have, word for word", async () => {
  const h = home();
  const door = openToolsDoor({ home: () => h.url, deviceToken: () => "" });
  ends.push(door.stop);
  const cfg = h.hub.configFor({ taskId: "t1" });
  door.holds(cfg.headers.Authorization!, h.hub.listingFor({ taskId: "t1" }));
  const said = async (r: Response) => [r.status, r.headers.get("allow"), await r.text()];
  for (const q of ["", "?sandbox=read-only"]) {
    const [here, there] = [door.base, h.url].map((b) => ({ url: `${b}/mcp${q}`, headers: cfg.headers })) as [Way, Way];
    for (const [method, params, id] of [["initialize", HELLO, 1], ["initialize", { ...HELLO, protocolVersion: "1999-01-01" }, 1], ["notifications/initialized", undefined, undefined], ["tools/list", {}, 2], ["ping", {}, 3], ["resources/list", {}, 4]] as const)
      expect([method, await said(await post(here, method, params, id))]).toEqual([method, await said(await post(there, method, params, id))]);
    expect(await said(await fetch(here.url, { headers: here.headers }))).toEqual(await said(await fetch(there.url, { headers: there.headers })));
  }
});

test("once the session is open a list is the home's newest, or the one it began with when the home is slow to say; a stranger's is never answered here", async () => {
  const h = home();
  const door = openToolsDoor({ home: () => h.url, deviceToken: () => "", listWaitMs: 50 });
  ends.push(door.stop);
  const cfg = h.hub.configFor({ taskId: "t1" });
  const held = door.holds(cfg.headers.Authorization!, h.hub.listingFor({ taskId: "t1" }));
  held.opened();
  const to = { url: `${door.base}/mcp`, headers: cfg.headers };
  h.hub.register("task", "newer", "Came later.", { type: "object" }, async () => "");
  expect(await handshake(to)).toEqual(["report_to_main", "newer"]);
  h.hold();
  expect(await within(handshake(to))).toEqual(["report_to_main"]);
  h.release();
  expect((await post({ ...to, headers: { Authorization: "Bearer dtk.no.one" } }, "tools/list", {})).status).toBe(401);
  held.end();
  h.asked.length = 0;
  await post(to, "initialize", HELLO);
  expect(h.asked).toEqual(["initialize"]); // nobody's here any more: the home's again
});

/** The home's sessions through a holder whose agent opens as Codex does: Ducter's tools first, or no session. */
function opens(h: ReturnType<typeof home>) {
  const specs: SessionSpec[] = [];
  const running: Holder[] = [];
  const agent = async (spec: SessionSpec): Promise<HarnessSession> => {
    specs.push(spec);
    const own = spec.mcp.find((m) => m.name === "ducter") as Way;
    const got = await within(handshake(own), patience);
    if (!Array.isArray(got)) throw new Error("required MCP servers failed to initialize: ducter: timed out handshaking with MCP server after 30s");
    return { id: "thr", canSteer: false, busy: () => false, send: async () => {}, interrupt: async () => {}, close: async () => {}, async *events() { await new Promise(() => {}); } } as never;
  };
  let holders: Holders;
  const sessions = createHomeSessions({
    dataDir: dir,
    local: { start: agent, available: async () => [] } as never,
    open: ({ lost }) =>
      (holders = createHolders({
        root: join(dir, "holders"),
        version: "1.0.0",
        stays: () => false,
        at: () => ({ url: h.url, token: "", here: true }),
        start: (at) => void running.push(startHolder({ dir: at, dataDir: dir, version: basename(at), harness: { start: agent } as never, left: () => {} })),
        lost,
      })),
  });
  ends.push(async () => {
    holders.close();
    for (const r of running) await r.stop();
  });
  return { sessions, specs };
}

test("a session opens on its computer while the home stands still; the agent is never shown the list itself", async () => {
  const h = home();
  const { sessions, specs } = opens(h);
  const spec = { harness: "codex", cwd: dir, permissionMode: "bypass", requireOwnTools: true, mcp: [h.hub.configFor({ taskId: "t1" })] } as SessionSpec;
  // The first one begins the holder; it is there before the home stands still.
  await sessions.harness.start({ ...spec, ownTools: h.hub.listingFor({ taskId: "t1" }) });
  h.hold();
  const s = await sessions.harness.start({ ...spec, ownTools: h.hub.listingFor({ taskId: "t1" }) });
  expect(s.openSteps?.map((x) => x.step)).toContain("Ducter's tools listed after");
  expect(h.asked).toEqual([]);
  expect(specs.every((x) => !("ownTools" in x))).toBe(true);
  // A home from before D1321 sends no list: as it was, the agent waits and gives up.
  patience = 20;
  await expect(sessions.harness.start(spec)).rejects.toThrow("timed out handshaking");
});

/** A runner whose agent's starts go as planned, on a clock the test moves. */
function planned(plan: (() => Promise<Partial<HarnessSession>>)[], extra: object = {}) {
  let at = 0;
  const came: string[] = []; // what the task was given since
  const core = createFakeCore(join(dir, "main"));
  registerTaskTools(core);
  (core.mcp as { listingFor?: unknown }).listingFor = (r: { taskId: string }): OwnTools => ({ server: { name: "ducter", version: "1" }, tools: [{ name: r.taskId, inputSchema: {} }, ...came.map((name) => ({ name, inputSchema: {} }))] });
  const specs: SessionSpec[] = [];
  const session = { id: "thr-1", canSteer: false, busy: () => false, send: async () => {}, interrupt: async () => {}, close: async () => {}, async *events() { await new Promise(() => {}); } };
  const harness = { start: async (spec: SessionSpec) => (specs.push(spec), { ...session, ...(await plan.shift()!()) }), available: async () => [] };
  const runner = createRunner(core, { harness: harness as never, newId: () => "tsk1", startNow: () => at, toolsRetryMs: 0, ...extra });
  ends.push(() => runner.dispose?.());
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
  ends.push(() => log.mockRestore());
  const raws = (k: string) => core.events.filter((e) => e.kind === "task_event").map((e) => (e.body as any).raw?.[k]).filter(Boolean);
  const open = () => runner.openTask({ persona: "p1", title: "Look at it", brief: "b", harness: "codex", place: { kind: "none", device: "local" } });
  return { core, runner, specs, lines, raws, open, came, pass: (ms: number) => void (at += ms) };
}

test("every part of a start is named: the try that failed, the pause, and what was neither the agent's nor ours to see", async () => {
  const p = planned([
    async () => (p.pass(31_000), Promise.reject(new Error("required MCP servers failed to initialize: ducter: timed out"))),
    async () => (p.pass(47_000), { openMs: 40_000, openSteps: [{ step: "open", ms: 40_000 }] }),
  ]);
  const card = await p.open();
  await p.runner.whenStarted(card.taskId);
  const open = p.raws("open").at(-1);
  expect(open.steps).toEqual([{ step: "prepare", ms: 0 }, { step: "try 1 failed", ms: 31_000 }, { step: "pause", ms: 0 }, { step: "start", ms: 47_000 }]);
  expect(open.inside).toEqual([{ step: "open", ms: 40_000 }, { step: "on the way", ms: 7_000 }]);
  expect(open.ms).toBe(78_000);
  expect(p.lines.find((l) => l.includes("took"))).toContain("took 1 m 18 s: prepare 0 ms, try 1 failed 31 s, pause 0 ms, start 47 s (open 40 s, on the way 7.0 s)");
  expect(p.specs[0]!.ownTools?.tools).toEqual([{ name: "tsk1", inputSchema: {} }]);
});

test("a start that stood still because Ducter itself did says so", async () => {
  let now = 0;
  const p = planned([async () => ((now += 41_250), {})], { standNow: () => now });
  await p.runner.whenStarted((await p.open()).taskId);
  expect(p.raws("open")[0].held).toBe(41_000); // all of it but the quarter second between two looks
});

test("a start that lasts says which agent is still starting, once; a quick one says nothing", async () => {
  let begun = () => {};
  const slow = planned([() => new Promise((r) => (begun = () => r({})))], { sayStartingMs: 1 });
  const card = await slow.open();
  while (!slow.raws("starting").length) await Bun.sleep(1);
  begun();
  await slow.runner.whenStarted(card.taskId);
  expect(slow.raws("starting")).toEqual([{ harness: "codex" }]);
  const quick = planned([async () => ({})], { sayStartingMs: 20 });
  await quick.runner.whenStarted((await quick.open()).taskId);
  await Bun.sleep(30); // past when it would have said it
  expect(quick.raws("starting")).toEqual([]);
});

test("a start on another computer says how long it took there", async () => {
  const link = { id: "w1", name: "vps-2", online: () => true, onOnline: () => () => {}, onSession: () => () => {}, call: async () => ({ sessionId: "s", canSteer: true, ms: 40_000 }) };
  expect((await remoteOps(link as never).harness.start({ harness: "codex", mcp: [] } as never)).openMs).toBe(40_000);
});

const TOOLS_DOWN = "required MCP servers failed to initialize: ducter: timed out";

test("the second try is told what the task has by then", async () => {
  const p = planned([async () => (p.came.push("connection_read"), Promise.reject(new Error(TOOLS_DOWN))), async () => ({})]);
  await p.runner.whenStarted((await p.open()).taskId);
  expect(p.specs.map((s) => s.ownTools?.tools.map((t) => t.name))).toEqual([["tsk1"], ["tsk1", "connection_read"]]);
});

test("a second try that fails has its line too", async () => {
  const p = planned([async () => (p.pass(31_000), Promise.reject(new Error(TOOLS_DOWN))), async () => (p.pass(20_000), Promise.reject(new Error(TOOLS_DOWN)))]);
  await p.runner.whenStarted((await p.open()).taskId).catch(() => {});
  const opens = p.raws("open");
  expect(opens.map((o) => [o.ms, !!o.failed])).toEqual([[31_000, true], [51_000, true]]);
  expect(opens[1].steps).toEqual([{ step: "prepare", ms: 0 }, { step: "try 1 failed", ms: 31_000 }, { step: "pause", ms: 0 }, { step: "try 2 failed", ms: 20_000 }]);
});

test("once the person stopped it, nothing says it is still starting", async () => {
  const p = planned([() => new Promise(() => {})], { sayStartingMs: 30 });
  const card = await p.open();
  while (!p.specs.length) await Bun.sleep(1);
  void p.runner.interrupt(card.taskId);
  await Bun.sleep(60); // past when it would have said it
  expect(p.raws("starting")).toEqual([]);
});

test("a list asked for after the open: the home's list or its no; an error page in front of a home that is down is neither", async () => {
  let home: () => Response = () => Response.json({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "newest" }] } });
  const door = openToolsDoor({ home: () => "http://home", deviceToken: () => "", fetch: (async () => home()) as never });
  ends.push(() => door.stop());
  const to = { url: `${door.base}/mcp`, headers: { Authorization: "Bearer a" } };
  door.holds("Bearer a", { server: { name: "ducter", version: "1" }, tools: [{ name: "first", inputSchema: { type: "object" } }] }).opened();
  const list = async () => ((await (await post(to, "tools/list", {}, 2)).json()) as any).result.tools.map((t: any) => t.name);
  expect(await list()).toEqual(["newest"]);
  for (const status of [530, 500, 404]) {
    home = () => new Response("<html>error 1033</html>", { status });
    expect(await list()).toEqual(["first"]);
  }
  home = () => new Response("no", { status: 401 });
  expect((await post(to, "tools/list", {}, 2)).status).toBe(401);
});
