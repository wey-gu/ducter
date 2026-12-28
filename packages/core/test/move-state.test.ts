// D1210 (design/move.md §5a): the states of a move, each change made by at most one, and the stand-in
// that answers on the port of a folder that may not run. The whole of it between real processes, killed at
// every step: packages/cli/test/move-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDeviceAuth } from "../src/auth.ts";
import { startCore } from "../src/core.ts";
import { homeIdentity } from "../src/home-key.ts";
import { standAway } from "../src/move-away.ts";
import { arrive, giveRelease, hold, incomingOf, letGo, MOVE_RECEIVED, moveStand, newRelease, releaseHash, saveOut, sendLock, takeBack, takeOver, takeRelease, wayTo, writeDurable, type MoveOut } from "../src/move-state.ts";
import { addWay, readWays } from "../src/reach-book.ts";

let root: string;
let dir: string;
const stops: (() => void)[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ducter-move-state-"));
  dir = join(root, "home");
  mkdirSync(dir);
});
afterEach(() => {
  for (const s of stops.splice(0)) s();
  rmSync(root, { recursive: true, force: true });
});
const NEW = "http://127.0.0.1:2";
const out = (o: Partial<MoveOut> = {}): MoveOut => ({ v: 1, id: "m1", code: "ABCD-EFGH-JKMN-PQRS", address: "http://127.0.0.1:1", ways: [wayTo(NEW)], events: 3, at: "2026-12-28T00:00:00.000Z", ...o });
const received = (o: object = {}) => writeDurable(join(dir, MOVE_RECEIVED), { v: 1, from: { computer: "old", partner: "Ducter" }, at: "2026-12-28T00:00:00.000Z", id: "m1", release: releaseHash("ABCD-EFGH-JKMN-PQRS"), ...o });

test("only a home may run, and of letting go and taking back one wins", () => {
  hold(dir, 1);
  expect(moveStand(dir)).toBe("held");
  expect(() => startCore({ dataDir: dir })).toThrow(/to another computer/);
  expect(letGo(dir)).toBe(true);
  expect(takeBack(dir)).toBe(false);
  expect(moveStand(dir)).toBe("gone");
  expect(() => startCore({ dataDir: dir })).toThrow(/has moved to another computer/);
  expect(takeOver(dir)).toBe(true);
  hold(dir, 1);
  expect(takeBack(dir)).toBe(true);
  expect(letGo(dir)).toBe(false);
  expect(moveStand(dir)).toBe("home");
});

test("the release: this move's only, however it is typed, and said twice it is the same yes", () => {
  received();
  expect(takeRelease(dir, newRelease())).toBe("wrong");
  expect(takeRelease(dir, "ABCD-EFGH-JKMN-PQRS", "another")).toBe("wrong");
  expect(moveStand(dir)).toBe("received");
  expect(takeRelease(dir, "abcd efgh jkmn pqrs")).toBe("ok");
  expect(moveStand(dir)).toBe("home");
  expect(takeRelease(dir, "ABCD-EFGH-JKMN-PQRS", "m1")).toBe("ok");
});

test("a copy from a file has no release", () => {
  received({ id: undefined, release: undefined });
  expect(takeRelease(dir, "ABCD-EFGH-JKMN-PQRS")).toBe("none");
  expect(moveStand(dir)).toBe("received");
});

test("arriving leaves the old computer's own addresses and name behind, and leads with this one's", () => {
  for (const [k, u] of [["tailnet", "https://old.tail1.ts.net"], ["lan", "http://192.168.1.2:7777"], ["domain", "https://ducter.example.com"]] as const) addWay(dir, k, u, { env: {} });
  writeFileSync(join(dir, "device-name"), "Old Mac\n");
  received({ ways: [wayTo(NEW)] });
  expect(arrive(dir)).toBe(true);
  const ways = readWays(dir, { env: {} });
  expect(ways.map((w) => w.url).sort()).toEqual([NEW, "https://ducter.example.com"]);
  expect(ways.find((w) => w.primary)?.url).toBe(NEW);
  expect(existsSync(join(dir, "device-name"))).toBe(false);
});

test("a kill between the two renames that put a received folder in place is finished by whoever looks next", () => {
  received();
  renameSync(dir, incomingOf(dir));
  expect(moveStand(dir)).toBe("received");
  expect(existsSync(incomingOf(dir))).toBe(false);
});

test("one send at a time; one that was killed is no longer in the way", () => {
  const free = sendLock(dir)!;
  expect(sendLock(dir)).toBeUndefined();
  free();
  writeFileSync(join(dir, "move-send.lock"), "99999999");
  expect(sendLock(dir)).toBeFunction();
});

test("it is not given while held; given as it is taken over here, this one is gone after all", async () => {
  let asked = 0;
  const there = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => (asked++, takeOver(dir), Response.json({ taken: "m1" })) });
  stops.push(() => there.stop(true));
  hold(dir, 1);
  saveOut(dir, out({ address: `http://127.0.0.1:${there.port}` }));
  expect(await giveRelease(dir, async () => false)).toBe(false);
  expect(asked).toBe(0);
  letGo(dir);
  expect(await giveRelease(dir, async () => false)).toBe(true);
  expect(moveStand(dir)).toBe("gone");
});

function stand() {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = probe.port!;
  void probe.stop(true);
  const away = standAway({ dataDir: dir, host: "127.0.0.1", port, version: "1.2.3", lookMs: 10 });
  stops.push(away.stop);
  return { away, url: `http://127.0.0.1:${port}` };
}
const frame = (url: string, token?: string) =>
  new Promise<{ t: string; ways: { url: string }[]; fp: string } | undefined>((r) => {
    const ws = new WebSocket(url.replace("http", "ws"), token ? { headers: { "x-ducter-device": token } } : ({} as never));
    ws.onmessage = (m) => (r(JSON.parse(String(m.data))), ws.close());
    ws.onerror = ws.onclose = () => r(undefined);
  });

test("gone: a device it knows is told the new address among two or more; nobody is told no, and nothing is proved", async () => {
  const auth = openDeviceAuth(dir);
  const fp = homeIdentity(dir).fp;
  const token = (auth.redeem(auth.createCode({ kind: "worker" }).code, { name: "far", role: "worker" }) as { token: string }).token;
  auth.close();
  hold(dir, 1);
  const { url } = stand();
  expect(await frame(`${url}/worker`, token)).toBeUndefined(); // held: nothing to say yet
  saveOut(dir, out());
  letGo(dir);
  let got: Awaited<ReturnType<typeof frame>>;
  // It looks at its folder on its own clock: the test's own time limit is the only one.
  while (!got) {
    got = await frame(`${url}/worker`, token);
    await Bun.sleep(5);
  }
  expect(got).toMatchObject({ t: "ways", fp });
  expect(got!.ways.map((w) => w.url)).toEqual([NEW, url]);
  expect(await frame(`${url}/worker`, "not-a-token")).toBeUndefined();
  // A worker leaves for good on 401 and changes its mind about itself on 403 (worker.ts).
  for (const path of ["/worker", "/.well-known/ducter-home?n=abcdefghijklmnop", "/.well-known/ducter-device?n=x", "/mcp"]) expect((await fetch(`${url}${path}`)).status).toBe(503);
  expect(await (await fetch(`${url}/health`)).json()).toEqual({ ok: true, away: "gone", pid: process.pid, version: "1.2.3" });
  expect(await (await fetch(`${url}/`)).text()).toContain(NEW);
});

test("received: the release lets it in once, over the network, and the port is free for the home", async () => {
  received();
  const { away, url } = stand();
  const give = (code: string) => fetch(`${url}/move/release`, { method: "POST", body: JSON.stringify({ id: "m1", code }) });
  expect((await give("AAAA-AAAA-AAAA-AAAA")).status).toBe(403);
  expect(await (await give("ABCD-EFGH-JKMN-PQRS")).json()).toEqual({ taken: "m1" });
  expect(await away.done).toBe(true);
  expect(moveStand(dir)).toBe("home");
  Bun.serve({ port: Number(new URL(url).port), hostname: "127.0.0.1", fetch: () => new Response("") }).stop(true);
});
