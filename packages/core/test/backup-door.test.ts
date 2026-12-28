// D1212: the rules of `/backup`: who may ask, what a screen sees in each state, when a night comes, and the one
// sentence after seven days. The work itself is a stand-in here; the real one is backup-home.test.ts, and with
// real processes packages/cli/test/backup-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackupVerb, BackupView } from "@ducter/protocol/src/backup.ts";
import type { MoveVerb, MoveView } from "@ducter/protocol/src/arrive.ts";
import { addDevice, newPlace } from "../src/auth.ts";
import { backupDue, troubleWords } from "../src/backup-door.ts";
import { readConfig, readStatus } from "../src/backup-home.ts";
import { doJob, type Job, type StartJob, type Step } from "../src/backup-job.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore } from "../src/core.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NIGHT = { start: "23:00", end: "07:00", tz: "UTC" };
let root: string;
const stops: (() => unknown)[] = [];
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ducter-backup-door-")));
  mkdirSync(join(root, "disk"));
});
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
  rmSync(root, { recursive: true, force: true });
});
async function until(ok: () => unknown, ms = 5000) {
  for (const end = Date.now() + ms; !(await ok()); await Bun.sleep(5)) if (Date.now() > end) throw new Error(`timed out: ${ok}`);
}
const places = { home: "/nonexistent", mounts: "" };
/** The jobs themselves, done here, with a hand on each: `hold` keeps it from starting. */
function jobs(clock?: FakeClock) {
  const all: { job: Job; killed: boolean; go: () => void }[] = [];
  let holding = false;
  const start = ((dataDir, job, said) => {
    let go = () => {};
    const held = holding ? new Promise<void>((r) => (go = r)) : Promise.resolve();
    const mine = { job: job as Job, killed: false, go };
    all.push(mine);
    const end = held.then(() => (mine.killed ? undefined : doJob(dataDir, job, (s: Step) => !mine.killed && said(s), { share: 1, places, store: { tries: 1, timeoutMs: 1000 }, ...(clock ? { now: () => clock.now() } : {}) })));
    return { end: end.then((r) => (mine.killed ? undefined : r)), kill: () => ((mine.killed = true), go()) };
  }) as StartJob;
  return { all, start, hold: (on: boolean) => void (holding = on), names: () => all.map((x) => x.job.do) };
}
function core(name = "home", o: { clock?: FakeClock; talked?: boolean } = {}) {
  const j = jobs(o.clock);
  const c = startCore({ dataDir: join(root, name), port: 0, persona: { id: "p", name: "Stone", identity: "" }, backups: { start: j.start, places }, ...(o.clock ? { clock: o.clock } : {}) });
  stops.push(() => c.stop());
  if (o.talked !== false) c.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: "the blue door" } } as never);
  const at = `http://127.0.0.1:${c.port}`;
  const ask = async <T>(path: string, v?: object, headers: Record<string, string> = {}) => {
    const r = await fetch(`${at}${path}`, { headers, ...(v ? { method: "POST", body: JSON.stringify(v) } : {}) });
    return { status: r.status, body: (await r.json()) as T };
  };
  const door = async (v?: BackupVerb) => (await ask<BackupView>("/backup", v)).body;
  return { c, j, ask, door, at };
}
const disk = () => ({ folder: join(root, "disk") });

test("from off to on: checked, the passphrase once and only to who asked, the first one, then the last time", async () => {
  const { c, j, door, ask } = core();
  expect(await door()).toEqual({ backup: { at: "off", offers: [] } });
  j.hold(true);
  const setting = door({ do: "use", place: disk() });
  await until(() => j.all.length === 1);
  expect((await door()).backup).toMatchObject({ at: "checking", place: { kind: "folder", name: "disk" } });
  j.all[0]!.go();
  const got = (await setting).backup;
  if (got.at !== "passphrase") throw new Error(got.at);
  expect(got.passphrase).toMatch(/^([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/);
  // Another of the person's devices sees that one is waiting to be written down, never the words.
  const phone = newPlace();
  addDevice(join(root, "home"), phone, { name: "phone", kind: "client", platform: "ios", computer: "phone" });
  const seen = await ask<BackupView>("/backup", undefined, { "x-forwarded-for": "192.168.1.9", authorization: `Bearer ${phone.token}` });
  expect(seen).toMatchObject({ status: 200, body: { backup: { at: "passphrase" } } });
  expect(JSON.stringify(seen)).not.toContain(got.passphrase!);
  expect((await door()).backup).toEqual(got);
  expect(await door({ do: "written" })).toMatchObject({ backup: { at: "first", place: { at: join(root, "disk", "Ducter Backup") } } });
  j.all[1]!.go();
  await until(async () => (await door()).backup.at === "on");
  expect(j.names()).toEqual(["use", "run"]);
  // Nowhere in the Log, and in no file here but as what it opens.
  expect(JSON.stringify(c.log.read({}))).not.toContain(got.passphrase!);
  expect(readFileSync(join(root, "home", "backup.json"), "utf8")).not.toContain(got.passphrase!);
  // Strangers and other sites get nothing.
  expect((await ask("/backup", undefined, { "x-forwarded-for": "192.168.1.9" })).status).toBe(401);
  expect((await ask("/backup", undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
  for (const bad of [{ do: "use" }, { do: "use", place: { bucket: {} } }, { do: "what" }, {}]) expect((await ask("/backup", bad)).status).toBe(400);
  j.hold(false);
  const anew = (await door({ do: "new_passphrase" })).backup;
  expect(anew).toMatchObject({ at: "passphrase", anew: true });
  expect((anew as { passphrase: string }).passphrase).not.toBe(got.passphrase);
  await door({ do: "written" });
  expect((await door({ do: "stop" })).backup).toMatchObject({ at: "off", left: { place: { name: "disk" } } });
  expect(existsSync(join(root, "disk", "Ducter Backup", "key.json"))).toBe(true);
});

test("a bad place says why and leaves the one there is; cancelled, nothing is changed; a move stops it all", async () => {
  const { j, door, c } = core();
  expect(await door({ do: "use", place: { folder: join(root, "nowhere") } })).toMatchObject({ backup: { at: "off" }, broke: { why: "not_there", place: { name: "nowhere" } } });
  expect(await door({ do: "use", place: { folder: "nowhere" } })).toMatchObject({ broke: { why: "bad_place" } });
  await door({ do: "use", place: disk() });
  await door({ do: "written" });
  await until(async () => (await door()).backup.at === "on");
  mkdirSync(join(root, "two"));
  j.hold(true);
  void door({ do: "use", place: { folder: join(root, "two") } });
  await until(async () => (await door()).backup.at === "checking");
  expect((await door()).backup).toMatchObject({ was: { name: "disk" } });
  expect((await door({ do: "cancel" })).backup).toMatchObject({ at: "on", place: { name: "disk" } });
  expect(existsSync(join(root, "two", "Ducter Backup"))).toBe(false);
  // The move takes the Log: what is being made stops, and nothing begins until it is over.
  await until(() => j.names().at(-1) === "run");
  const n = j.all.length;
  c.move.freeze();
  expect(j.all.at(-1)!.killed).toBe(true);
  await door({ do: "now" });
  expect(j.all.length).toBe(n);
  c.move.unfreeze();
  await door({ do: "now" });
  expect(j.all.length).toBe(n + 1);
});

test("every night, at any hour once one was missed, and a place that fails is asked less and less", () => {
  const at = Date.parse("2026-12-28T12:00:00Z"); // noon
  const last = (h: number) => ({ last: { at: new Date(at - h * HOUR).toISOString(), sent: 1, name: "m/1" } });
  expect(backupDue({}, at, NIGHT)).toBe(true); // the first one doesn't wait for the night
  expect(backupDue(last(13), at, NIGHT)).toBe(false);
  expect(backupDue(last(13), at + 12 * HOUR, NIGHT)).toBe(true);
  expect(backupDue(last(1), at + 9 * HOUR, NIGHT)).toBe(false); // made by hand this evening
  expect(backupDue(last(40), at, NIGHT)).toBe(true);
  expect(backupDue(last(-50), at, NIGHT)).toBe(true); // the clock was set back
  const failed = (tries: number, minutes: number) => backupDue({ ...last(50), tried: new Date(at - minutes * 60_000).toISOString(), trouble: { why: "unreachable", since: "", days: [], tries } }, at, NIGHT);
  expect([failed(1, 29), failed(1, 31), failed(3, 100), failed(3, 121), failed(9, 350), failed(9, 361)]).toEqual([false, true, false, true, false, true]);
});

test("a disk in a drawer: tried each day, said once after seven, and again only after it has worked", async () => {
  const clock = new FakeClock(Date.parse("2026-12-01T03:00:00Z"));
  const { c, j, door } = core("home", { clock });
  await door({ do: "use", place: disk() });
  await door({ do: "written" });
  await until(async () => (await door()).backup.at === "on");
  rmSync(join(root, "disk"), { recursive: true });
  const said = () => c.log.read({ kinds: ["ai_msg"] }).map((e) => (e.body as { text: string }).text).filter((t) => /backup|备份/.test(t));
  let done = j.all.length;
  for (let d = 1; d <= 12; d++) {
    clock.advance(DAY);
    // The one before may be ending at this very moment: then the next minute's look starts it.
    await until(() => j.all.length > done || (clock.advance(61_000), false));
    await until(() => readStatus(join(root, "home")).trouble?.days.length === d);
    done = j.all.length;
    clock.advance(61_000);
    if (d === 5) expect(said()).toEqual([]);
  }
  expect(said()).toHaveLength(1);
  expect(said()[0]).toMatch(/I can't find disk|找不到 disk/);
  expect((await door()).backup).toMatchObject({ at: "on", trouble: { why: "not_there", long: true } });
});

test("the sentence, in both languages", () => {
  const place = { kind: "disk" as const, name: "Backup Disk", at: "/x" };
  expect(troubleWords("not_there", place, 7, "zh")).toBe("已经 7 天没备份成了：那块硬盘没接上。");
  expect(troubleWords("full", { ...place, kind: "drive", name: "Google Drive" }, 8, "en")).toBe("I haven't managed a backup for 8 days: Google Drive is full.");
});

test("from a backup, on a new Ducter's own page: looked for, chosen, brought, checked, received; and a wrong passphrase", async () => {
  const old = core("old");
  const r = (await old.door({ do: "use", place: disk() })).backup as { passphrase: string };
  await old.door({ do: "written" });
  await until(async () => (await old.door()).backup.at === "on");
  await old.c.stop();
  const fresh = core("fresh", { talked: false });
  const door = async (v?: MoveVerb) => (await fresh.ask<MoveView>("/move", v)).body;
  expect((await door()).arriving).toEqual({ at: "choose", copies: [] });
  expect(await door({ do: "look", place: disk(), passphrase: "ABCD-EFGH-JKMN-PQRS" })).toMatchObject({ arriving: { at: "choose" }, broke: { why: "passphrase" } });
  mkdirSync(join(root, "empty"));
  expect(await door({ do: "look", place: { folder: join(root, "empty") }, passphrase: "x" })).toMatchObject({ arriving: { at: "choose" }, broke: { why: "nothing" } });
  const found = (await door({ do: "look", place: disk(), passphrase: r.passphrase })).arriving;
  if (found?.at !== "found") throw new Error(JSON.stringify(found));
  expect(found.backups).toHaveLength(1);
  expect(JSON.stringify(found)).not.toContain(r.passphrase);
  fresh.j.hold(true);
  expect((await door({ do: "bring", id: found.backups[0]!.id })).arriving).toMatchObject({ at: "receiving", copy: true, asOf: found.backups[0]!.at });
  fresh.j.all.at(-1)!.go();
  await until(async () => (await door()).arriving?.at === "received");
  expect((await door()).arriving).toMatchObject({ copy: true, asOf: found.backups[0]!.at });
  // Not after all: it goes, and the page is where it began.
  expect((await door({ do: "choose" })).arriving?.at).toBe("choose");
  expect(existsSync(join(root, "fresh.incoming"))).toBe(false);
  expect(readConfig(join(root, "fresh"))).toBeUndefined();
});
