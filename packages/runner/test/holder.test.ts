// D1100 phase 2 (design/link.md, "The holder"): sessions outlive the Ducter that opened them.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { openLinkStore } from "@ducter/protocol/src/link-store.ts";
import { readHolderCard, startHolder, type Holder } from "../src/holder.ts";
import { createWorkerHost } from "../src/worker-host.ts";
import { allowedByPath, countHeld, createHolders, type Holders } from "../src/holders.ts";
import { createHomeSessions } from "../src/home-sessions.ts";
import { toolsThroughDoor } from "../src/session-host.ts";

/** An agent the test speaks for. */
function fakeAgent() {
  const queue: any[] = [];
  let wake: (() => void) | undefined;
  let over = false;
  const a = {
    id: crypto.randomUUID(),
    canSteer: true,
    working: true,
    heard: [] as string[],
    own: undefined as { name: string }[] | undefined,
    announced: () => a.own,
    compact: async () => void a.heard.push("(compact)"),
    busy: () => a.working,
    say: (text: string) => (queue.push({ role: "assistant", text }), wake?.()),
    send: async (text: string) => void a.heard.push(text),
    interrupt: async () => {},
    close: async () => ((over = true), wake?.()),
    async *events() {
      for (;;) {
        while (queue.length) yield queue.shift();
        if (over) return;
        await new Promise<void>((r) => (wake = r));
      }
    },
  };
  return a;
}

let dir: string;
let agents: ReturnType<typeof fakeAgent>[];
let running: Map<string, Holder>;
let left: string[];
let open: Holders[];
let opens: Promise<void> | undefined; // until then no agent is up
beforeEach(() => {
  opens = undefined;
  dir = mkdtempSync(join(tmpdir(), "ducter-holder-"));
  (agents = []), (running = new Map()), (left = []), (open = []);
});
afterEach(async () => {
  for (const h of open) h.close();
  for (const h of running.values()) await h.stop();
  rmSync(dir, { recursive: true, force: true });
});

const root = () => join(dir, "holders");
function begin(at: string, away?: { idleAwayMs?: number; emptyAwayMs?: number }) {
  const version = basename(at);
  const h = startHolder({
    dir: at,
    dataDir: dir,
    version,
    harness: { start: async () => (await opens, agents.push(fakeAgent()), agents.at(-1)!) } as never,
    left: (why) => void (left.push(`${version}: ${why}`), running.delete(version)),
    ...away,
  });
  running.set(version, h);
}
/** A Ducter of this version: its holders, and what the home hears from it. */
async function ducter(version: string, away?: Parameters<typeof begin>[1]) {
  const got: any[] = [];
  const holders = createHolders({ root: root(), version, start: (at) => begin(at, away) });
  open.push(holders);
  await holders.find();
  holders.up((f) => got.push(f));
  return { holders, got };
}
async function until<T>(f: () => T | undefined | false): Promise<T> {
  for (const end = Date.now() + 8000; Date.now() < end; await Bun.sleep(5)) {
    const x = f();
    if (x) return x;
  }
  throw new Error("it never came");
}
const answer = (got: any[], id: string) => until(() => got.find((f) => f.t === "res" && f.id === id));
const start = (key: string, id: string) => ({ t: "req", id, op: "start", args: { key, spec: { harness: "claude-code", cwd: dir, mcp: [] } } });
const texts = (got: any[], key: string) => got.filter((f) => f.t === "ev" && f.key === key).map((f) => [f.n, f.ev.text]);

test("a session goes on while Ducter is replaced: same agent, every word once, in order", async () => {
  const one = await ducter("1.0.0");
  one.holders.request(start("s", "h:1"));
  expect(await answer(one.got, "h:1")).toMatchObject({ ok: true });
  one.holders.heard({ t: "from", key: "s", n: 0 } as never);
  agents[0]!.say("a");
  await until(() => texts(one.got, "s").length === 1);
  one.holders.heard({ t: "ack", key: "s", n: 1 } as never);
  one.holders.close(); // the update: that Ducter is gone
  agents[0]!.say("b");
  agents[0]!.say("c");

  const two = await ducter("2.0.0");
  expect(two.holders.sessions()).toMatchObject([{ key: "s", harness: "claude-code", busy: true }]);
  two.holders.request({ t: "req", id: "h:2", op: "attach", args: { key: "s" } });
  expect((await answer(two.got, "h:2")).result).toMatchObject({ canSteer: true, busy: true });
  two.holders.heard({ t: "from", key: "s", n: 1 } as never);
  agents[0]!.say("d");
  await until(() => texts(two.got, "s").length === 3);
  expect(texts(two.got, "s")).toEqual([[2, "b"], [3, "c"], [4, "d"]]);
  two.holders.request({ t: "req", id: "h:3", op: "send", args: { key: "s", text: "and then?" } });
  await answer(two.got, "h:3");
  expect(agents[0]!.heard).toEqual(["and then?"]);
  expect(agents.length).toBe(1);
});

test("a new version opens its sessions in its own holder; the old holder leaves after its last one", async () => {
  const one = await ducter("1.0.0", { emptyAwayMs: 30 });
  one.holders.request(start("old", "h:1"));
  await answer(one.got, "h:1");
  one.holders.close();
  const two = await ducter("2.0.0");
  two.holders.request(start("new", "h:2"));
  await answer(two.got, "h:2");
  await until(() => two.holders.sessions().length === 2);
  expect([...running.keys()]).toEqual(["1.0.0", "2.0.0"]);
  two.holders.request({ t: "req", id: "h:3", op: "close", args: { key: "old" } });
  await until(() => left.length);
  expect(left).toEqual(["1.0.0: nothing left to hold"]);
  expect(existsSync(join(root(), "1.0.0", "holder.json"))).toBe(false);
  await until(() => two.holders.sessions().length === 1); // the list hears the old one end a moment later
  expect(two.holders.sessions().map((s) => s.key)).toEqual(["new"]);
});

test("a holder that died with words nobody had read: the next Ducter still gets them, then the end", async () => {
  const one = await ducter("1.0.0");
  one.holders.request(start("s", "h:1"));
  await answer(one.got, "h:1");
  one.holders.heard({ t: "from", key: "s", n: 0 } as never);
  one.holders.down();
  agents[0]!.say("last words");
  const db = join(root(), "1.0.0", "link.db");
  await until(() => {
    const s = openLinkStore(db);
    const n = s.journal.last("s");
    s.close();
    return n === 1;
  });
  one.holders.close();
  // The process is gone at once, as after a power cut: its folder as it stood then.
  cpSync(join(root(), "1.0.0"), join(dir, "kept"), { recursive: true });
  await running.get("1.0.0")!.stop();
  rmSync(join(root(), "1.0.0"), { recursive: true, force: true });
  cpSync(join(dir, "kept"), join(root(), "1.0.0"), { recursive: true });

  const two = await ducter("2.0.0", { emptyAwayMs: 30 });
  expect(two.holders.held()).toEqual(["s"]);
  two.holders.heard({ t: "from", key: "s", n: 0 } as never);
  await until(() => two.got.some((f) => f.t === "end"));
  expect(texts(two.got, "s")).toEqual([[1, "last words"]]);
  expect(two.got.find((f) => f.t === "end")).toMatchObject({ key: "s", n: 2, offline: true });
  two.holders.heard({ t: "ack", key: "s", n: 2 } as never);
  await until(() => !existsSync(join(root(), "1.0.0")));
});

test("a start asked twice opens one agent, also from the next Ducter", async () => {
  const one = await ducter("1.0.0");
  one.holders.request(start("s", "h:1"));
  await answer(one.got, "h:1");
  one.holders.close();
  const two = await ducter("1.0.0");
  two.holders.request(start("s", "h:1")); // its answer was lost on the way
  expect(await answer(two.got, "h:1")).toMatchObject({ ok: true });
  expect(agents.length).toBe(1);
});

test("stopping Ducter stops the sessions; only this user can read the holder's key, and nothing answers without it", async () => {
  const one = await ducter("1.0.0");
  one.holders.request(start("s", "h:1"));
  await answer(one.got, "h:1");
  const card = readHolderCard(join(root(), "1.0.0"))!;
  expect(statSync(join(root(), "1.0.0", "holder.json")).mode & 0o777).toBe(0o600);
  expect((await fetch(`http://127.0.0.1:${card.port}`)).status).toBe(401);
  one.holders.stop();
  await until(() => left.length);
  expect(left).toEqual(["1.0.0: told to stop"]);
});

test("a holder whose folder was deleted under it still ends when it is told to", async () => {
  const { holders, got } = await ducter("1.0.0");
  holders.request(start("s", "h:1"));
  await answer(got, "h:1");
  const h = running.get("1.0.0")!;
  rmSync(root(), { recursive: true, force: true });
  await h.stop();
  expect(left).toEqual(["1.0.0: stopped"]);
});

test("a session nobody holds: attach says it is gone, a message says so", async () => {
  const one = await ducter("1.0.0");
  one.holders.request({ t: "req", id: "h:1", op: "attach", args: { key: "x" } });
  one.holders.request({ t: "req", id: "h:2", op: "send", args: { key: "x", text: "hi" } });
  expect(await answer(one.got, "h:1")).toMatchObject({ ok: true, result: null });
  expect(await answer(one.got, "h:2")).toMatchObject({ ok: false });
  expect(running.size).toBe(0); // asking starts no process
});

test("on the home itself only Ducter's own address goes through the door: the person's Mem and their own servers stay", () => {
  const spec = {
    harness: "claude-code",
    cwd: "/x",
    env: { NMEM_API_URL: "http://127.0.0.1:14242" },
    mcp: [
      { name: "ducter", url: "http://127.0.0.1:7777/mcp?t=1" },
      { name: "theirs", url: "http://localhost:3000/mcp" },
    ],
  } as never;
  const out = toolsThroughDoor(spec, "http://127.0.0.1:7777", "http://127.0.0.1:5001");
  expect(out.mcp.map((m) => (m as { url: string }).url)).toEqual(["http://127.0.0.1:5001/mcp?t=1", "http://localhost:3000/mcp"]);
  expect(out.env).toEqual({ NMEM_API_URL: "http://127.0.0.1:14242" });
});

test("a session in a folder macOS allows by the app's path stays in Ducter's own process (D1110)", async () => {
  const home = "/Users/ann";
  expect(["Documents/tax", "Desktop", "Library/Mobile Documents/x"].map((d) => allowedByPath(`${home}/${d}`, "darwin", home))).toEqual([true, true, true]);
  expect([`${home}/dev/mem`, `${home}/Documents2`, undefined].map((d) => allowedByPath(d, "darwin", home))).toEqual([false, false, false]);
  expect([allowedByPath("/Volumes/usb/x", "darwin", home), allowedByPath(`${home}/Documents`, "linux", home)]).toEqual([true, false]);
  const here: any[] = [];
  let begun = 0;
  const holders = createHolders({ root: root(), version: "1", start: () => void begun++, stays: () => true, fallback: (f) => here.push(f) });
  open.push(holders);
  expect(holders.request(start("k1", "r1"))).toBe(true);
  expect([here.map((f) => f.id), begun]).toEqual([["r1"], 0]);
});

test("a commit is refused in a folder where a holder's session opens or is in a turn, and only there (D1159)", async () => {
  const w = await ducter("1.0.0");
  const done: string[] = [];
  const res: any[] = [];
  const host = createWorkerHost({ dataDir: dir, harness: {} as never, mainBase: "http://127.0.0.1:1", deviceToken: "t", extraOps: { merge: async () => (done.push("merge"), { ok: true }), openPr: async () => (done.push("openPr"), { ok: true }) }, send: (f: object) => void res.push(f) } as never);
  countHeld(host, w.holders);
  const commit = async (op: string, worktree: string) => {
    await host.handle({ t: "req", id: res.length + 1, op, args: { place: { kind: "repo", repoPath: dir, worktree }, pr: { commit: "t" } } });
    return res.at(-1).result;
  };
  const no = { ok: false, refusal: { code: "still_working" } };
  let up!: () => void;
  opens = new Promise((r) => (up = r));
  w.holders.request(start("s", "h:1"));
  await until(() => w.holders.sessions().length);
  expect(await commit("merge", dir)).toMatchObject(no); // it opens
  up();
  await answer(w.got, "h:1");
  agents[0]!.say("on it");
  expect(await commit("openPr", dir)).toMatchObject(no);
  expect(host.turningOn("claude-code")).toBe(1);
  expect(await commit("openPr", join(dir, "other"))).toEqual({ ok: true });
  agents[0]!.working = false;
  w.holders.request({ t: "req", id: "h:2", op: "send", args: { key: "s", text: "x" } });
  await until(() => !w.holders.sessions()[0]!.busy);
  expect(await commit("merge", dir)).toEqual({ ok: true });
  // D1161: closed in the middle of a turn, for the person to go on with it in their terminal: it isn't at work here.
  agents[0]!.working = true;
  w.holders.request({ t: "req", id: "h:3", op: "send", args: { key: "s", text: "y" } });
  await until(() => w.holders.sessions()[0]?.busy);
  expect(await commit("merge", dir)).toMatchObject(no);
  w.holders.request({ t: "req", id: "h:4", op: "close", args: { key: "s" } });
  await answer(w.got, "h:4");
  await until(() => !w.holders.sessions().length);
  expect([await commit("merge", dir), host.turningOn("claude-code")]).toEqual([{ ok: true }, 0]);
  expect(done).toEqual(["openPr", "merge", "merge"]);
});

test("a home that starts while the one before it closes a session there hears of it once it has ended", async () => {
  const one = await ducter("1.0.0");
  one.holders.request(start("s", "h:1"));
  await answer(one.got, "h:1");
  let end!: () => void;
  const a = agents[0]!;
  const close = a.close;
  a.close = async () => (await new Promise<void>((r) => (end = r)), close());
  one.holders.request({ t: "req", id: "h:2", op: "close", args: { key: "s" } });
  await until(() => end);
  one.holders.close();
  const two = await ducter("1.0.0");
  two.holders.request({ t: "req", id: "h:3", op: "attach", args: { key: "s" } });
  await Bun.sleep(50);
  expect(two.got.filter((f) => f.id === "h:3")).toEqual([]);
  end();
  expect(await answer(two.got, "h:3")).toMatchObject({ ok: true });
});

test("the home's own session in a holder compacts and says its agent's commands, also after the home restarts (D1165)", async () => {
  const home = () => createHomeSessions({ dataDir: dir, local: { available: async () => [] } as never, open: ({ lost }) => {
    const h = createHolders({ root: root(), version: "1.0.0", start: (at) => begin(at), lost, stays: () => false });
    open.push(h);
    return h;
  } });
  const one = home();
  const s = await one.harness.start({ harness: "claude-code", cwd: dir, mcp: [] } as never);
  await s.compact!();
  expect(agents[0]!.heard).toEqual(["(compact)"]);
  expect(s.older).toBeUndefined();
  expect(s.announced!()).toBeUndefined();
  agents[0]!.own = [{ name: "ship" }];
  agents[0]!.say("hello");
  await until(() => s.announced!()?.length);
  expect(s.announced!()).toEqual([{ name: "ship" }]);
  one.close();
  const two = home();
  await two.find(new Set([s.linkKey!]));
  const back = (await two.harness.attach!(s.linkKey!, 0))!.session;
  expect(back.announced!()).toEqual([{ name: "ship" }]);
  await back.compact!();
  expect(agents[0]!.heard).toEqual(["(compact)", "(compact)"]);
});
