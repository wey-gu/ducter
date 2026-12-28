// D1210 (design/move.md §5a): a move and its way back between two real homes on this computer
// (`ducter up`), with every process killed (SIGKILL) at every step of the switch-over. What only this
// catches: two homes answering at once, a state with no way out, an event lost between the last write of
// the old one and the bundle, and a stand-in that doesn't come up, step down or tell a worker the way.
// A few seconds each, all of it real starts and stops; the states alone are in core/test/move-state.test.ts.
// One whole move and one file's restore run every time; the kills where a move's or the link's code changes and
// for a release (.github/workflows/ci.yml, "link faults"), and here with LINK_FAULTS=all.
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const more = test.if(process.env.LINK_FAULTS === "all");
const MAIN = resolve(import.meta.dir, "../src/main.ts");
const MOVE = resolve(import.meta.dir, "../src/move.ts");
const I18N = resolve(import.meta.dir, "../src/i18n.ts");
const HOLD = resolve(import.meta.dir, "../src/hold.ts");

type Proc = ReturnType<typeof Bun.spawn> & { log: string };
type Side = "old" | "new";
let dir: string;
let env: Record<string, string>;
let port: Record<Side, number>;
const running = new Set<Proc>();
let watching = false;
let watched: Promise<void>;
let both: string[] = [];

const at = (s: Side) => `http://127.0.0.1:${port[s]}`;
const data = (s: Side) => join(dir, s);
const has = (s: Side, f: string) => existsSync(join(data(s), f));
let n = 0;
function spawn(args: string[], more: Record<string, string> = {}): Proc {
  const log = join(dir, `p${++n}.log`);
  const p = Object.assign(Bun.spawn([process.execPath, ...args], { env: { ...env, ...more }, stdout: Bun.file(log), stderr: Bun.file(`${log}.err`), stdin: "ignore" }), { log }) as Proc;
  running.add(p);
  void p.exited.then(() => running.delete(p));
  return p;
}
const read = (p: Proc) => (existsSync(p.log) ? readFileSync(p.log, "utf8") : "");
async function until(what: string, ok: () => unknown, ms = 30_000) {
  for (const end = Date.now() + ms; ; ) {
    if (await (async () => ok())().catch(() => false)) return void (process.env.MOVE_TIMES && console.error(`${(performance.now() / 1000).toFixed(1)} s  ${what}`));
    if (Date.now() > end) {
      const logs = readdirSync(dir).filter((f) => /^p\d+\.log/.test(f)).map((f) => `--- ${f}\n${readFileSync(join(dir, f), "utf8").slice(-1500)}`);
      throw new Error(`timed out: ${what}\n${logs.join("\n")}`);
    }
    await Bun.sleep(30);
  }
}
const health = async (s: Side) => (await (await fetch(`${at(s)}/health`, { signal: AbortSignal.timeout(2000) })).json()) as { headSeq?: number; away?: string };
const isHome = async (s: Side) => typeof (await health(s)).headSeq === "number";
const isAway = async (s: Side, away: string) => (await health(s)).away === away;

const ducter = (s: Side, ...args: string[]) => spawn([MAIN, ...args, "--port", String(port[s]), "--data-dir", data(s)]);
const up = (s: Side) => ducter(s, "up", "--headless", "--no-desktop");
async function run(s: Side, ...args: string[]): Promise<{ code: number; out: string }> {
  const p = ducter(s, "move", ...args);
  const code = await p.exited;
  return { code, out: read(p) };
}
async function kill(p: Proc) {
  p.kill("SIGKILL");
  await p.exited;
}
/** `ducter move --receive --listen`, ready for the old one: on a port of its own, as without `--port`. */
async function listen(s: Side): Promise<{ p: Proc; code: string; address: string }> {
  const p = spawn([MAIN, "move", "--receive", "--listen", "--host", "127.0.0.1", "--at", at(s), "--data-dir", data(s)], { DUCTER_PORT: String(port[s]) });
  await until("it listens", () => /--code \S+/.test(read(p)));
  const [, address, code] = /--to (\S+) --code (\S+)/.exec(read(p))!;
  return { p, code: code!, address: address! };
}
/** `ducter move --to`, waiting at one step (file `at-<step>`) until it is killed or let on (file `go`). */
function send(s: Side, l: { code: string; address: string }, stopAt?: string): Proc {
  rmSync(join(dir, "go"), { force: true });
  const src = `
    import { existsSync, writeFileSync } from "node:fs";
    import { cmdMove } from ${JSON.stringify(MOVE)};
    import { translator } from ${JSON.stringify(I18N)};
    import { stopHolders } from ${JSON.stringify(HOLD)};
    process.exit(await cmdMove({
      t: translator("en"), dataDir: ${JSON.stringify(data(s))}, json: false, plan: false, computer: ${JSON.stringify(s)}, platform: process.platform,
      port: ${port[s]}, to: ${JSON.stringify(l.address)}, code: ${JSON.stringify(l.code)}, env: process.env, offerMs: ${stopAt ? 1000 : 15_000}, stopSessions: () => stopHolders(${JSON.stringify(data(s))}),
      async step(at) {
        if (at !== ${JSON.stringify(stopAt ?? "")}) return;
        writeFileSync(${JSON.stringify(dir)} + "/at-" + at, "");
        while (!existsSync(${JSON.stringify(dir)} + "/go")) await Bun.sleep(20);
      },
    }));`;
  const file = join(dir, `send${n}.ts`);
  writeFileSync(file, src);
  return spawn(["run", file]);
}
const reached = (step: string) => until(`the move is at ${step}`, () => existsSync(join(dir, `at-${step}`)));
const go = () => writeFileSync(join(dir, "go"), "");
async function done(p: Proc, code = 0) {
  expect({ code: await p.exited, out: read(p), err: code === 0 ? readFileSync(`${p.log}.err`, "utf8") : "" }).toMatchObject({ code });
  return read(p);
}

function events(s: Side): string[] {
  const db = new Database(join(data(s), "ducter.db"), { readonly: true });
  try {
    return (db.query("SELECT seq, kind, body FROM events ORDER BY seq").all() as object[]).map((e) => JSON.stringify(e));
  } finally {
    db.close();
  }
}
/** Everything the one that let go ever wrote is in the other, in the same order; none lost, none changed. */
function nothingLost(from: Side, to: Side) {
  const a = events(from);
  expect(a.some((e) => e.includes("the blue door"))).toBe(true);
  expect(events(to).slice(0, a.length)).toEqual(a);
}
async function talk(s: Side, text: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port[s]}/ws`);
  await new Promise<void>((r, no) => ((ws.onopen = () => r()), (ws.onerror = () => no(new Error("no socket")))));
  ws.send(JSON.stringify({ t: "hello" }));
  ws.send(JSON.stringify({ t: "send", text, clientId: crypto.randomUUID() }));
  await until("it is in the Log", () => events(s).some((e) => e.includes(text)));
  ws.close();
}
async function moved(from: Side, to: Side) {
  await until(`${to} runs`, () => isHome(to));
  expect(has(from, "move-gone.json")).toBe(true);
  nothingLost(from, to);
  await talk(to, `still here ${++n}`);
}

/** Never two: looked at all the time, whatever a test does. */
async function watch() {
  while (watching) {
    const a = await isHome("old").catch(() => false);
    const b = a && (await isHome("new").catch(() => false));
    if (b && (await isHome("old").catch(() => false))) both.push(new Date().toISOString());
    await Bun.sleep(15);
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "ducter-switch-"));
  for (const d of ["home", "bin", "worker"]) mkdirSync(join(dir, d));
  writeFileSync(join(dir, "worker/agents-seen.json"), JSON.stringify({ rows: [{ id: "claude-code", installed: true, loggedIn: true }] }));
  writeFileSync(join(dir, "bin/claude"), `#!/bin/sh\n[ "$1" = auth ] && echo '{"loggedIn":true}' || echo "2.1.0 (Claude Code)"\n`, { mode: 0o755 });
  for (const other of ["codex", "pi", "gemini", "nmem", "gh"]) writeFileSync(join(dir, "bin", other), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  env = { ...(process.env as Record<string, string>), HOME: join(dir, "home"), PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, SHELL: "/bin/sh", DUCTER_SCRIPTED_MODEL: "1", DUCTER_HOLDER: "off", DUCTER_MEMORY: "off", DUCTER_PUSH: "off", DUCTER_LOCALE: "en", DUCTER_SAVED_KEY: "file", NO_COLOR: "1", GH_CONFIG_DIR: join(dir, "gh") };
  for (const k of ["DUCTER_PORT", "DUCTER_DATA_DIR", "DUCTER_HOST", "NODE_ENV"]) delete env[k];
  const free = [0, 0].map(() => Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }));
  port = { old: free[0]!.port, new: free[1]!.port };
  for (const f of free) f.stop(true);
  both = [];
  watching = true;
  watched = watch();
}, 20_000);
afterEach(async () => {
  watching = false;
  await watched;
  for (const p of [...running]) await kill(p);
  for (const holders of ["old/holders-home", "new/holders-home", "worker/holders"].map((h) => join(dir, h)))
    for (const v of existsSync(holders) ? readdirSync(holders) : [])
      try {
        process.kill((JSON.parse(readFileSync(join(holders, v, "holder.json"), "utf8")) as { pid: number }).pid, "SIGKILL");
      } catch {
        /* gone already */
      }
  rmSync(dir, { recursive: true, force: true });
  expect(both).toEqual([]);
}, 20_000);

async function start(): Promise<Proc> {
  const p = up("old");
  await until("the old one runs", () => isHome("old"));
  await talk("old", "remember the blue door");
  return p;
}

test("a move and the way back: the new one runs, the old one says where, a computer that does tasks follows both times", async () => {
  env.DUCTER_HOLDER = "on"; // as shipped: the sessions' own process has to stop too
  const old = await start();
  const pair = ducter("old", "pair", "--worker", "--json");
  await pair.exited;
  const code = JSON.parse(read(pair).split("\n").find((l) => l.startsWith("{"))!).code;
  spawn([MAIN, "worker", "--data-dir", join(dir, "worker"), "--join", at("old"), "--code", code, "--name", "far"]);
  const online = async (s: Side) => ((await (await fetch(`${at(s)}/devices/online`)).json()) as { workers: { hello?: unknown }[] }).workers.some((w) => w.hello);
  await until("its worker is online", () => online("old"));
  await talk("old", "#soak task t1 count=20 every=50 slow=0");
  await until("the task takes steps", () => events("old").some((e) => e.includes("t1 step 3")));

  const l = await listen("new");
  const out = await done(send("old", l));
  expect(out).toContain("the new one is running");
  await moved("old", "new");
  const steps = (s: Side) => events(s).flatMap((e) => /"output":"t1 step (\d+)"/.exec(JSON.parse(e).body)?.slice(1).map(Number) ?? []);
  await until("every step of the task, once", () => steps("new").length === 20);
  expect(steps("new")).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  await until("the worker is at the new one", () => online("new"));

  // The same process, now the one that says where it went. It proves nothing and starts nothing.
  expect(old.exitCode).toBeNull();
  await until("the old one says where it went", () => isAway("old", "gone"));
  // A task's own folder never travels: the way back keeps it, and whatever else was in the old folder.
  mkdirSync(join(data("old"), "scratch", "made"), { recursive: true });
  writeFileSync(join(data("old"), "scratch", "made", "letter.md"), "hello");
  writeFileSync(join(data("old"), "something-else"), "kept");
  expect((await fetch(`${at("old")}/.well-known/ducter-home?n=abcdefghijklmnop`)).status).toBe(503);
  expect(await (await fetch(at("old"))).text()).toContain(at("new"));
  expect((await run("old", "--other-is-gone", "--yes")).out).toContain("still there");
  expect((await run("old", "--unfreeze")).code).toBe(1);

  // Back: the same move the other way round. The one that stood in is the home again, in its own process.
  const back = await listen("old");
  await done(send("new", back));
  await moved("new", "old");
  expect(readFileSync(join(data("old"), "scratch", "made", "letter.md"), "utf8")).toBe("hello");
  const aside = readdirSync(dir).find((n) => n.startsWith("old.before-"))!;
  expect(readFileSync(join(dir, aside, "something-else"), "utf8")).toBe("kept");
  await until("the worker is back", () => online("old"));
  expect(old.exitCode).toBeNull();
  expect(await back.p.exited).toBe(0);
}, 120_000);

more("the sender is killed at every step: before letting go it can be taken back or sent again, after it the new one starts", async () => {
  await start();
  for (const step of ["still", "packed", "sent"]) {
    rmSync(join(dir, `at-${step}`), { force: true });
    const l = await listen("new");
    const s = send("old", l, step);
    await reached(step);
    await kill(s);
    await until("the old one says it is held", () => isAway("old", "held")); // it starts over as that one
    expect((await run("old")).out).toContain("ducter move --unfreeze");
    await kill(l.p);
    if (step === "sent") {
      // It has everything and may still not start: not by itself, not by a guess, not on a bare yes.
      const n2 = up("new");
      await until("it waits", () => isAway("new", "received"));
      expect((await run("new", "--code", "AAAA-BBBB-CCCC-DDDD")).code).toBe(1);
      expect((await run("new", "--other-is-gone")).out).toContain("Nothing was changed");
      await kill(n2);
    }
    if (step !== "still") {
      expect((await run("old", "--unfreeze")).code).toBe(0);
      await until("the old one runs again", () => isHome("old"));
      await talk("old", `after ${step}`);
    }
  }
  const l = await listen("new");
  const s = send("old", l, "gone");
  await reached("gone");
  await kill(s);
  await moved("old", "new"); // the stand-in gives the release
}, 120_000);

more("the old one is killed: while it stops, and after it let go; its sessions' own process ends all the same", async () => {
  env.DUCTER_HOLDER = "on";
  const old = await start();
  await talk("old", "#soak task t1 count=3 every=20 slow=0");
  const holders = () => readdirSync(join(data("old"), "holders-home")).filter((v) => existsSync(join(data("old"), "holders-home", v, "holder.json"))).map((v) => (JSON.parse(readFileSync(join(data("old"), "holders-home", v, "holder.json"), "utf8")) as { pid: number }).pid);
  await until("its session has a process of its own", () => holders().length > 0);
  const [holder] = holders();
  await until("the task is done", () => events("old").some((e) => JSON.parse(e).kind === "report"));
  const l = await listen("new");
  const s = send("old", l, "still");
  await until("it is held", () => has("old", "move-held.json"));
  await kill(old);
  // Started again in the middle: still nobody's home.
  const again = up("old");
  await until("it stands in", () => isAway("old", "held"));
  await reached("still");
  await kill(again);
  go();
  expect(await done(s)).toContain("Leave `ducter up` running here");
  expect(() => process.kill(holder!, 0)).toThrow();
  await moved("old", "new");
  const third = up("old");
  await until("it says where it went", () => isAway("old", "gone"));
  await kill(third);
}, 60_000);

more("the new one is killed: while it receives, after it received, and right after it was let in", async () => {
  await start();
  let l = await listen("new");
  let s = send("old", l, "packed");
  await reached("packed");
  await kill(l.p);
  go();
  expect(await done(s, 1)).toContain("To send it again");

  l = await listen("new");
  s = send("old", l, "sent");
  await reached("sent");
  await kill(l.p);
  go();
  const said = await done(s);
  const release = /ducter move --code (\S+)/.exec(said)![1]!;
  await until("the old one says where it went", () => isAway("old", "gone"));
  // Nobody runs, and the old one doesn't take over by itself.
  expect((await run("old")).out).toContain(release);

  const first = up("new");
  await until("it is let in", () => has("new", "move-arrived.json"));
  await kill(first);
  up("new");
  await moved("old", "new");
}, 60_000);

more("the answer is lost and the two can't meet: the release typed by hand, then the new one gone for good", async () => {
  const old = await start();
  const l = await listen("new");
  const s = send("old", l, "sent");
  await reached("sent");
  await kill(l.p);
  go();
  const release = /ducter move --code (\S+)/.exec(await done(s))![1]!;
  await kill(old);
  const typed = ducter("new", "move", "--code", release);
  await moved("old", "new");
  // It burns down. The old one asks, says what is lost, and runs again.
  await kill(typed);
  const no = await run("old", "--other-is-gone");
  expect(no.code).toBe(1);
  expect(no.out).toContain("is lost");
  ducter("old", "move", "--other-is-gone", "--yes");
  await until("the old one runs again", () => isHome("old"));
  await talk("old", "back again");
}, 60_000);

test("a bundle file restores: refused while the other runs, started on the person's word", async () => {
  const old = await start();
  writeFileSync(join(data("old"), "public-url"), `${at("old")}\n`);
  const file = join(dir, "backup.ducter");
  const passphrase = "ABCD-EFGH-JKMN-PQRS";
  const piped = async (s: Side, ...args: string[]) => {
    const p = Bun.spawn([process.execPath, MAIN, "move", ...args, "--passphrase-stdin", "--port", String(port[s]), "--data-dir", data(s)], { env, stdin: new Blob([`${passphrase}\n`]), stdout: "pipe", stderr: "ignore" });
    return { out: await new Response(p.stdout).text(), code: await p.exited };
  };
  expect((await piped("old", "--bundle", file)).code).toBe(0);
  expect((await piped("new", "--receive", file)).out).toContain("ducter move --other-is-gone");
  expect((await run("new", "--other-is-gone", "--yes")).out).toContain("still there");
  await kill(old);
  ducter("new", "move", "--other-is-gone", "--yes");
  await until("it runs", () => isHome("new"));
  expect(events("new").some((e) => e.includes("the blue door"))).toBe(true);
  await talk("new", "restored");
}, 60_000);
