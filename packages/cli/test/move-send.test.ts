// D627, D1211: `ducter move --to` against a new computer's door in one process (move-door.ts), with a fake for
// the Ducter that runs here: what is sent and what is said. A wrong code or address changes nothing, a drop on
// the way leaves the old home held (and `--unfreeze` takes it back). Two real homes and every kill:
// move-switch.test.ts; the door's own rules: packages/core/test/move-door.test.ts.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLog } from "@ducter/core/src/log.ts";
import { parseArgs } from "../src/args.ts";
import { translator } from "../src/i18n.ts";
import { cmdMove, openRead, readLog, type MoveCtx } from "../src/move.ts";
import type { MoveHost } from "../src/move-host.ts";
import { createMoveDoor, type MoveDoor } from "@ducter/core/src/move-door.ts";
import { ownAddresses } from "@ducter/core/src/move-net.ts";
import { writeAlive } from "@ducter/core/src/update.ts";
import { homeIdentity } from "@ducter/core/src/home-key.ts";
import { hold, incomingOf, incomingStand, isNewHome, moveStand, readOut, readProgress, releaseHash } from "@ducter/core/src/move-state.ts";

const en = translator("en");
const NOW = Date.parse("2026-11-27T12:00:00Z");
let home: string;
let oldDir: string;

function fakeOld() {
  mkdirSync(oldDir, { recursive: true });
  const log = openLog({ path: join(oldDir, "ducter.db"), persona: "default" });
  log.append({ stream: "persona:default", origin: "user", kind: "user_msg", body: { text: "帮我修好 CI" } as never });
  log.append({ stream: "fw:t1", origin: "partner", kind: "task_open", body: { taskId: "t1", title: "Fix the CI", project: "", place: { kind: "none" }, harness: "claude-code", brief: "b" } as never });
  log.append({ stream: "fw:t1", origin: "system", kind: "task_state", body: { taskId: "t1", attention: "working", residency: "hot" } as never });
  log.append({ stream: "keep:k1", origin: "system", kind: "keep", body: { keepId: "k1", title: "Watch the PR", said: "watch #12", from: { kind: "loop", taskId: "t1" }, run: "same", wakes: [{ kind: "changes" }], life: "on", createdAt: "2026-11-27T00:00:00.000Z", made: "task_loop" } as never });
  log.close?.();
  writeFileSync(join(oldDir, "persona.json"), JSON.stringify({ name: "小鸭" }));
  writeFileSync(join(oldDir, "device-name"), "Old Mac\n");
  writeFileSync(join(oldDir, "settings.json"), JSON.stringify({ language: "zh" }));
  writeFileSync(join(oldDir, "keys.env"), "DEEPSEEK_API_KEY=send-not-real\n");
  writeFileSync(join(oldDir, "mcp.secret"), "move-secret\n");
  homeIdentity(oldDir);
  mkdirSync(join(oldDir, "media"), { recursive: true });
  writeFileSync(join(oldDir, "media", "a.png"), "x".repeat(1024));
  mkdirSync(join(oldDir, "apps", "a1"), { recursive: true });
  writeFileSync(join(oldDir, "apps", "a1", "app.json"), JSON.stringify({ id: "a1", name: "Tracker", version: 1 }));
}

function fakeHost() {
  let frozen = false;
  const host: MoveHost = {
    async freeze() {
      frozen = true;
      return { frozen, running: [] };
    },
    async status() {
      return { frozen, running: [] };
    },
    async unfreeze() {
      frozen = false;
      return { frozen, running: [] };
    },
    async still() {
      hold(oldDir, 0); // as the home does, already stopped
      return { frozen, running: [] };
    },
    close() {},
  };
  return { host, isFrozen: () => frozen };
}

const baseCtx = (dataDir: string): MoveCtx => ({ t: en, dataDir, json: false, plan: false, computer: "Old Mac", platform: "darwin", env: { DUCTER_SAVED_KEY: "file" }, now: NOW, version: "1.2.3", offerMs: 0 });

const open: { stop(): void }[] = [];
/** A new computer: the door alone, on a port of its own. */
function newOne(target: string, version = "1.2.3"): { door: MoveDoor; address: string; code(): string; stop(): void } {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, s) => new URL(req.url).pathname === "/health" ? Response.json({ ok: true, pid: process.pid }) : (door.handle(req, s.requestIP(req)?.address) ?? new Response("", { status: 404 })) });
  const address = `http://127.0.0.1:${server.port}`;
  const door: MoveDoor = createMoveDoor({ dataDir: target, version, host: "127.0.0.1", port: () => server.port!, gate: () => undefined, isNew: () => isNewHome(target), changed() {}, self: [], env: { DUCTER_SAVED_KEY: "file" }, copyDirs: [] });
  const one = { door, address, code: () => (door.view().arriving as { code: string }).code, stop: () => (door.stop(), void server.stop(true)) };
  open.push(one);
  return one;
}
const post = (address: string, verb: object) => fetch(`${address}/move`, { method: "POST", body: JSON.stringify(verb) });
async function waiting(target: string, version?: string) {
  const n = newOne(target, version);
  await post(n.address, { do: "wait", address: n.address, exact: true });
  return { ...n, code: n.code() };
}

function eventsOf(dir: string): unknown[] {
  const db = openRead(join(dir, "ducter.db"));
  try {
    return db.query("SELECT seq, ts, stream, origin, kind, body FROM events ORDER BY seq").all();
  } finally {
    db.close();
  }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ducter-move-send-"));
  oldDir = join(home, "old", ".ducter");
  fakeOld();
});
afterEach(() => {
  for (const o of open.splice(0)) o.stop();
  rmSync(home, { recursive: true, force: true });
});

describe("ducter move --receive --listen and --to", () => {
  test("the command parses --receive --listen and --unfreeze", () => {
    const a = parseArgs(["move", "--receive", "--listen"]);
    expect(a.ok && a.args.listen).toBe(true);
    expect(a.ok && a.args.receive).toBeUndefined();
    const b = parseArgs(["move", "--unfreeze"]);
    expect(b.ok && b.args.unfreeze).toBe(true);
    const c = parseArgs(["move", "--to", "http://127.0.0.1:9", "--code", "ABCD-EFGH-JKMN"]);
    expect(c.ok && c.args.to).toBe("http://127.0.0.1:9");
  });

  test("the send round-trips the same Log and files beside the new home", async () => {
    const target = join(home, "new", ".ducter");
    const l = await waiting(target);
    const { host, isFrozen } = fakeHost();
    const send: string[] = [];
    const code = await cmdMove({
      ...baseCtx(oldDir),
      to: l.address,
      code: l.code,
      host,
      probe: async () => ({ agents: [{ name: "Codex", signedIn: true }], github: true }),
      print: (s) => send.push(s),
    } as never);
    expect(code).toBe(0);
    expect(isFrozen()).toBe(true);
    // Let go here, and there exactly this release let it in.
    const out = readOut(oldDir)!;
    expect(moveStand(oldDir)).toBe("gone");
    expect(incomingStand(target)).toBe("arrived");
    expect(JSON.parse(readFileSync(join(incomingOf(target), "move-arrived.json"), "utf8"))).toMatchObject({ id: out.id, release: releaseHash(out.code) });
    expect(out.taken).toBeString();
    expect(send.join("\n")).toContain("the new one is running");
    expect(send.join("\n")).toContain(`told the new address here: ${l.address}`);
    expect(send.join("\n")).not.toContain(out.code);
    expect(readFileSync(join(incomingOf(target), "move-arrived.json"), "utf8")).not.toContain(out.code);
    expect(l.door.view().arriving).toEqual({ at: "starting" });
    expect(existsSync(join(oldDir, "move-progress.json")) || existsSync(`${oldDir}.outgoing`)).toBe(false);
    expect(eventsOf(incomingOf(target))).toEqual(eventsOf(oldDir));
    // The same tasks; what worked here is on this computer for the new one (D1211).
    const [there, was] = [readLog(incomingOf(target))!, readLog(oldDir)!];
    expect(there.open.map((o) => o.taskId)).toEqual(was.open.map((o) => o.taskId));
    expect(there.open.find((o) => o.taskId === "t1")!.place).toMatchObject({ kind: "none", device: expect.any(String), dir: join(oldDir, "scratch/t1") });
    for (const f of ["persona.json", "settings.json", "keys.env", "mcp.secret", "home-key.pem", "media/a.png", "apps/a1/app.json"]) {
      expect(readFileSync(join(incomingOf(target), f))).toEqual(readFileSync(join(oldDir, f)));
    }
  });

  test("a task in the person's terminal: nothing is sent, and this home goes on", async () => {
    const said: string[] = [];
    const { host, isFrozen } = fakeHost();
    const l = await waiting(join(home, "lent", ".ducter"));
    const go = () => cmdMove({ ...baseCtx(oldDir), to: l.address, code: l.code, host, print: (s: string) => said.push(s) } as never);
    // Said by the home itself, which holds nothing still for it.
    const freeze = host.freeze;
    host.freeze = async () => ({ frozen: false, running: [], lent: [{ taskId: "t1", title: "Fix the CI" }] });
    expect(await go()).toBe(1);
    expect(said.join("\n")).toContain("Fix the CI");
    // By an older one, from its file: let go of again.
    host.freeze = freeze;
    writeFileSync(join(oldDir, "in-terminal.json"), JSON.stringify({ version: 1, tasks: { t9: { state: "yours" } } }));
    expect(await go()).toBe(1);
    expect(isFrozen()).toBe(false);
    expect(moveStand(oldDir)).toBe("home");
    expect(readProgress(oldDir)?.broke).toEqual({ why: "tasks_lent", tasks: ["t9"] });
    expect(l.door.view().arriving?.at).toBe("waiting");
  });

  test("a wrong code is refused and writes nothing", async () => {
    const target = join(home, "wrong", ".ducter");
    const l = await waiting(target);
    const { host } = fakeHost();
    const send: string[] = [];
    const code = await cmdMove({
      ...baseCtx(oldDir),
      to: l.address,
      code: "ZZZZ-ZZZZ-ZZZZ",
      host,
      probe: async () => ({}),
      print: (s) => send.push(s),
    } as never);
    expect(code).toBe(1);
    expect(send.join("\n")).toContain("isn't the code");
    expect(send.join("\n")).toContain("Nothing changed here");
    expect(l.door.view()).toMatchObject({ arriving: { at: "waiting", code: l.code } }); // still, the same one
    expect(existsSync(target)).toBe(false);
  });

  test("an address nobody answers at changes nothing; one lost on the way leaves it held, and --unfreeze takes it back", async () => {
    const { host, isFrozen } = fakeHost();
    const send: string[] = [];
    const code = await cmdMove({
      ...baseCtx(oldDir),
      to: "http://127.0.0.1:1",
      code: "ABCD-EFGH-JKMN",
      host,
      probe: async () => ({}),
      print: (s) => send.push(s),
    } as never);
    expect(code).toBe(1);
    expect(isFrozen()).toBe(false);
    expect(send.join("\n")).toContain("Nothing changed here");

    const target = join(home, "lost", ".ducter");
    const l = await waiting(target);
    send.length = 0;
    const lost = await cmdMove({
      ...baseCtx(oldDir),
      to: l.address,
      code: l.code,
      host,
      step: (at: string) => (at === "packed" ? post(l.address, { do: "choose" }) : undefined),
      print: (s: string) => send.push(s),
    } as never);
    expect(lost).toBe(1);
    expect(moveStand(oldDir)).toBe("held");
    expect(send.join("\n")).toContain("To send it again");
    expect(existsSync(incomingOf(target))).toBe(false);
    const lifted: string[] = [];
    expect(await cmdMove({ ...baseCtx(oldDir), unfreeze: true, host, print: (s) => lifted.push(s) } as never)).toBe(0);
    expect(moveStand(oldDir)).toBe("home");
    expect(lifted.join("\n")).toContain("Unfrozen");
  });

  test("an older Ducter there is refused before anything changes", async () => {
    const l = await waiting(join(home, "older", ".ducter"));
    const { host, isFrozen } = fakeHost();
    const send: string[] = [];
    expect(await cmdMove({ ...baseCtx(oldDir), version: "1.3.0", to: l.address, code: l.code, host, print: (s: string) => send.push(s) } as never)).toBe(1);
    expect(send.join("\n")).toContain("older Ducter (1.2.3)");
    expect(isFrozen()).toBe(false);
  });

  test("asked for from the app, it goes on by itself when the wait is over; from a script it stops there", async () => {
    const busy = () => {
      const f = fakeHost();
      const running = async () => ({ frozen: f.isFrozen(), running: [{ taskId: "t1", title: "Fix the CI" }] });
      return { ...f, host: { ...f.host, freeze: async () => (await f.host.freeze(), running()), status: running } as MoveHost };
    };
    const target = join(home, "app", ".ducter");
    const l = await waiting(target);
    const go = (host: MoveHost, env: object) => cmdMove({ ...baseCtx(oldDir), env: { ...baseCtx(oldDir).env, ...env }, to: l.address, code: l.code, host, waitMs: 1, print: () => {} } as never);
    const script = busy();
    expect(await go(script.host, {})).toBe(1);
    expect([script.isFrozen(), moveStand(oldDir)]).toEqual([false, "home"]);
    expect(await go(busy().host, { DUCTER_MOVE_DOOR: "1" })).toBe(0);
    expect(moveStand(oldDir)).toBe("gone");
  });

  test("taken back while it is being sent: it stays here, and what was sent can't start", async () => {
    const target = join(home, "raced", ".ducter");
    const l = await waiting(target);
    const { host } = fakeHost();
    const send: string[] = [];
    const step = (at: string) => (at === "sent" ? cmdMove({ ...baseCtx(oldDir), unfreeze: true, print: () => {} } as never) : undefined);
    expect(await cmdMove({ ...baseCtx(oldDir), to: l.address, code: l.code, host, step, print: (s: string) => send.push(s) } as never)).toBe(1);
    expect(send.join("\n")).toContain("taken back here");
    expect([moveStand(oldDir), incomingStand(target)]).toEqual(["home", "received"]);
  });

  test("the listener asks the Ducter that runs here, prints each code, and says what came", async () => {
    const target = join(home, "listen", ".ducter");
    mkdirSync(target, { recursive: true });
    const n = newOne(target);
    writeAlive(target, "1.2.3");
    const lines: string[] = [];
    const p = cmdMove({ ...baseCtx(target), listen: true, bindHost: "127.0.0.1", port: Number(new URL(n.address).port), print: (s: string) => lines.push(s) });
    const said = async (what: RegExp) => {
      for (const until = Date.now() + 5000; !what.test(lines.join("\n")) && Date.now() < until; ) await Bun.sleep(10);
      if (!what.test(lines.join("\n"))) throw new Error(lines.join("\n") + JSON.stringify(n.door.view()));
      return what.exec(lines.join("\n"))!;
    };
    const [, address, code] = await said(/--to (\S+) --code (\S+)/);
    expect(await cmdMove({ ...baseCtx(oldDir), to: address!, code: code!, host: fakeHost().host, probe: async () => ({ github: true }), print: () => {} })).toBe(0);
    await said(/This is your Ducter now/);
    expect(lines.join("\n")).toContain("Received 小鸭");
    expect((await fetch(`${n.address}/move/release`, { method: "POST", body: JSON.stringify({ id: readOut(oldDir)!.id, code: readOut(oldDir)!.code }) })).status).toBe(200);
    expect(await p).toBe(0);
  });

  test("this computer's own network address refuses while Ducter here would listen only to itself", async () => {
    const [ip] = ownAddresses();
    if (!ip) return; // no network here
    const lines: string[] = [];
    const ctx = { ...baseCtx(join(home, "own", ".ducter")), listen: true, env: {}, at: `http://${ip}:17777`, print: (s: string) => lines.push(s) };
    expect(await cmdMove({ ...ctx, bindHost: "127.0.0.1" })).toBe(1);
    expect(lines.join("\n")).toContain("--host 0.0.0.0");
    lines.length = 0;
    expect(await cmdMove({ ...ctx, env: { DUCTER_HOST: "0.0.0.0" } })).toBe(1); // nothing runs, and nothing to start it with
    expect(lines.join("\n")).toContain("ducter up");
  });

  test("a target that already has work refuses before listening", async () => {
    const lines: string[] = [];
    expect(await cmdMove({ ...baseCtx(oldDir), listen: true, bindHost: "127.0.0.1", print: (s: string) => lines.push(s) })).toBe(1);
    expect(lines.join("\n")).toContain("already has a Ducter with work");
  });
});
