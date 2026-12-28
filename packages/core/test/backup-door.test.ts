// D1212: the rules of `/backup`: who may ask, what a screen sees in each state, when a night comes, and the one
// sentence after seven days. The work itself is a stand-in here; the real one is backup-home.test.ts, and with
// real processes packages/cli/test/backup-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackupVerb, BackupView } from "@ducter/protocol/src/backup.ts";
import type { MoveVerb, MoveView } from "@ducter/protocol/src/arrive.ts";
import { addDevice, newPlace } from "../src/auth.ts";
import { awayWords, backupDue, createBackupDoor, keptWords, skippedWords, toldWords, troubleWords, waitsWords } from "../src/backup-door.ts";
import { dropNewLock, newLock, readConfig, readSaid, readStatus, writeConfig, writeSaid, writeStatus } from "../src/backup-home.ts";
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
function core(name = "home", o: { clock?: FakeClock; talked?: boolean; giveUpMs?: number } = {}) {
  const j = jobs(o.clock);
  const c = startCore({ dataDir: join(root, name), port: 0, persona: { id: "p", name: "Stone", identity: "" }, backups: { start: j.start, places, ...(o.giveUpMs ? { giveUpMs: o.giveUpMs } : {}) }, ...(o.clock ? { clock: o.clock } : {}) });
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

test("two folders one passphrase opens are both on the page, and either can be brought; a passphrase whose making was given up is none", async () => {
  const pass = async (x: ReturnType<typeof core>, v: BackupVerb) => {
    const b = (await x.door(v)).backup;
    if (b.at === "passphrase") await x.door({ do: "written" });
    await until(async () => (await x.door()).backup.at === "on");
    return b.at === "passphrase" ? b.passphrase! : "";
  };
  const one = core("one", { giveUpMs: 300 });
  const words = await pass(one, { do: "use", place: disk() });
  // It takes for ever: given up on, and the one before is the one, with nothing left to write down.
  one.j.hold(true);
  expect(await one.door({ do: "new_passphrase" })).toMatchObject({ backup: { at: "on" }, broke: { why: "unreachable" } });
  one.j.hold(false);
  // As if it had been killed after its first word.
  const config = readConfig(join(root, "one"))!;
  expect((await newLock(join(root, "one"), { places })).ok).toBe(true);
  dropNewLock(join(root, "one"));
  expect(readConfig(join(root, "one"))).toMatchObject({ written: true });
  expect(readConfig(join(root, "one"))!.lock).toBe(config.lock);
  await one.c.stop();
  cpSync(join(root, "one"), join(root, "two"), { recursive: true });
  const two = core("two");
  await pass(two, { do: "use", place: disk(), beside: true });
  await two.c.stop();
  const fresh = core("fresh", { talked: false });
  const door = async (v?: MoveVerb) => (await fresh.ask<MoveView>("/move", v)).body;
  const found = (await door({ do: "look", place: disk(), passphrase: words })).arriving;
  if (found?.at !== "found") throw new Error(JSON.stringify(found));
  expect([found.place.at, ...found.more!.map((f) => f.place.at)].sort()).toEqual(["Ducter Backup", "Ducter Backup 2"].map((x) => join(root, "disk", x)));
  const other = found.more![0]!;
  await door({ do: "bring", id: other.backups[0]!.id });
  await until(async () => (await door()).arriving?.at === "received");
  expect((readConfig(join(root, "fresh.incoming"))!.on!.where as { root: string }).root).toBe(other.place.at);
});

/** The door alone, with jobs that end as told and a clock of its own. */
function alone(ends: (job: Job) => unknown) {
  const dataDir = join(root, "alone");
  mkdirSync(dataDir, { recursive: true });
  const clock = new FakeClock(Date.parse("2026-12-01T03:00:00Z"));
  const at: number[] = [];
  const lines: string[] = [];
  let room = true;
  const start = ((_, job) => {
    at.push(clock.now());
    const r = ends(job as Job);
    if (r instanceof Error) throw r;
    return { end: Promise.resolve(r), kill() {} };
  }) as StartJob;
  const d = createBackupDoor({ dataDir, gate: () => undefined, start, frozen: () => false, quiet: () => ({ ...NIGHT }), zone: () => "UTC", clock, places, say: (text) => room && (lines.push(text("en")), true) });
  stops.push(() => d.stop());
  writeConfig(dataDir, { v: 1, on: { place: { kind: "disk", name: "Backup Disk", at: "/x" }, where: { root: "/x" } }, writer: "0".repeat(12), lock: "", written: true });
  const view = async () => (await (await d.handle(new Request("http://127.0.0.1/backup", { headers: { host: "127.0.0.1" } }), "127.0.0.1")!).json()) as BackupView;
  const days = async (n: number) => {
    for (let m = 0; m < n * 24 * 12; m++) clock.advance(5 * 60_000), await Promise.resolve(), await Promise.resolve(), await Promise.resolve();
  };
  return { dataDir, clock, at, lines, view, days, room: (r: boolean) => void (room = r) };
}

for (const [how, end] of [["dies without a word", undefined], ["can't even be started", new Error("no such program")], ["fails and can't write it down", { ok: false, why: "no_space" }]] as const)
  test(`a night that ${how} is a night that failed: waited after, on the page, and said after seven days, also with this disk full`, async () => {
    const x = alone(() => end);
    if (process.getuid?.() !== 0) chmodSync(x.dataDir, 0o500); // nothing can be written: as on a full disk
    try {
      await x.days(8);
      expect(x.at.length).toBeLessThan(60); // 11,520 before
      expect(x.at.length).toBeGreaterThan(8);
      expect((await x.view()).backup).toMatchObject({ at: "first", trouble: { why: end && "why" in end ? "no_space" : "failed", long: true } });
      expect(x.lines).toEqual([end && "why" in end ? "I haven't managed a backup for 7 days: this computer's disk is full." : "I haven't managed a backup for 7 days: something went wrong while making it."]);
    } finally {
      chmodSync(x.dataDir, 0o700);
    }
  });

test("a new passphrase or another place is said once, when there is room; what stays unread here after a week too", async () => {
  const last = { at: "2026-12-01T02:00:00.000Z", sent: 1, name: "m/1" };
  const x = alone(() => {
    writeStatus(x.dataDir, { last: { ...last, at: new Date(x.clock.now()).toISOString() }, flaws: { skipped: { n: 2, some: ["media/", "saved/vault.enc"] }, since: "2026-12-01T03:00:00.000Z" } });
    return { ok: true };
  });
  writeStatus(x.dataDir, { last });
  writeSaid(x.dataDir, { tell: { what: "passphrase" } });
  x.room(false);
  await x.days(1);
  expect(x.lines).toEqual([]);
  x.room(true);
  await x.days(1);
  expect(x.lines).toEqual([toldWords({ what: "passphrase" }, "en")]);
  expect(readSaid(x.dataDir).tell).toBeUndefined();
  expect((await x.view()).backup).toMatchObject({ at: "on", flaws: { skipped: { n: 2, some: ["media/", "saved/vault.enc"] } }, offers: [] });
  await x.days(8);
  expect(x.lines.slice(1)).toEqual(["My backups keep missing 2 things, because I can't read them on this computer: media/, saved sign-ins and cards."]);
});

test("those sentences in Chinese", () => {
  expect(toldWords({ what: "passphrase" }, "zh")).toBe("备份换了新口令，之前的已经不用了。不是你换的话，告诉我。");
  expect(toldWords({ what: "place", place: "Dropbox", was: "bk" }, "zh")).toBe("备份改放到 Dropbox 了，bk 里的还留着。不是你改的话，告诉我。");
  expect(skippedWords({ n: 4, some: ["a", "b", "c", "d"] }, "zh")).toBe("备份里一直少 4 样东西，因为我在这台电脑上读不了：a、b、c…。");
  expect(awayWords({ n: 12, some: ["media/a.jpg", "media/b.jpg"] }, "zh")).toBe("我备份的文件里，有 12 个已经不在这台电脑上了：media/a.jpg、media/b.jpg…。不是有意删的话，之前的备份里还有。");
  expect(waitsWords(undefined, "zh")).toBe("备份的口令换出来一周了，还没有人说已经抄好。没抄的话，到设置的“备份”里换一个新的：没有口令，谁也打不开备份。");
  expect(waitsWords({ kind: "disk", name: "移动硬盘", at: "x" }, "zh")).toBe("移动硬盘 已经能放备份了，但要有人说新口令抄好了，备份才会去那里。在设置的“备份”里。");
  expect(keptWords({ kind: "bucket", name: "bk", at: "x" }, "zh")).toBe("让我忘掉的那些 AI 记录里的内容，还留在 bk 的旧备份里，我在那里删不掉。");
});

test("another Ducter's place, then beside it without saying the place again; the places to change to while it is on; and two taps are one", async () => {
  const one = core("one");
  const words = ((await one.door({ do: "use", place: disk() })).backup as { passphrase: string }).passphrase;
  await one.door({ do: "written" });
  await until(async () => (await one.door()).backup.at === "on");
  expect((await one.door()).backup).toHaveProperty("offers");
  const two = core("two");
  expect((await two.ask("/backup", { do: "use", beside: true })).status).toBe(400); // beside what?
  expect(await two.door({ do: "use", place: disk() })).toMatchObject({ broke: { why: "another", place: { name: "disk" } } });
  expect((await two.door({ do: "use", beside: true })).backup).toMatchObject({ at: "passphrase", place: { at: join(root, "disk", "Ducter Backup 2") } });
  // The same later, when somebody else came to the place it has.
  await two.door({ do: "written" });
  await until(async () => (await two.door()).backup.at === "on");
  writeStatus(join(root, "two"), { ...readStatus(join(root, "two")), trouble: { why: "another", since: "2026-12-01T00:00:00Z", days: [], tries: 1 }, tried: new Date().toISOString() });
  expect((await two.door({ do: "use", beside: true })).backup).toMatchObject({ place: { at: join(root, "disk", "Ducter Backup 3") } });
  expect(readdirSync(join(root, "disk")).sort()).toEqual(["Ducter Backup", "Ducter Backup 2", "Ducter Backup 3"]);
  // Changed to another place: the partner has it to say, without the passphrase.
  expect(readSaid(join(root, "two")).tell).toMatchObject({ what: "place" });

  const fresh = core("fresh", { talked: false });
  const move = async (v?: MoveVerb) => (await fresh.ask<MoveView>("/move", v)).body;
  expect((await move({ do: "look", place: { folder: join(root, "nowhere") }, passphrase: words })).broke).toMatchObject({ why: "not_there", place: { name: "nowhere" } });
  await move({ do: "look", place: disk(), passphrase: words });
  await until(async () => (await move()).arriving?.at !== "looking");
  const found = (await move()).arriving;
  if (found?.at !== "found") throw new Error(JSON.stringify(found));
  // One that turns out damaged on the way is still marked so when the page is opened again.
  const at = found.place.at;
  const pieces = readdirSync(join(at, "p")).map((p) => [join(at, "p", p), readFileSync(join(at, "p", p))] as const);
  for (const [p, bytes] of pieces) writeFileSync(p, Buffer.alloc(bytes.length));
  await move({ do: "bring", id: found.backups[0]!.id });
  await until(async () => (await move()).broke?.why === "damaged");
  expect((await move()).arriving).toMatchObject({ at: "found", backups: [{ id: found.backups[0]!.id, damaged: true }] });
  for (const [p, bytes] of pieces) writeFileSync(p, bytes);
  fresh.j.hold(true);
  await move({ do: "bring", id: found.backups[0]!.id });
  await move({ do: "bring", id: found.backups[0]!.id });
  expect(fresh.j.names()).toEqual(["look", "look", "bring", "bring"]);
  fresh.j.all.at(-1)!.go();
  await until(async () => (await move()).arriving?.at === "received");
});

test("a computer that slept isn't stuck; a night that says nothing for twenty minutes awake is", async () => {
  const x = alone(() => ({}));
  let kills = 0;
  const real = Date.now;
  let more = 0;
  Date.now = () => real() + more;
  try {
    const d = createBackupDoor({ dataDir: x.dataDir, gate: () => undefined, start: (() => ({ end: new Promise(() => {}), kill: () => void kills++ })) as StartJob, frozen: () => false, quiet: () => NIGHT, zone: () => "UTC", clock: x.clock, places, say: () => false });
    stops.push(() => d.stop());
    const minutes = (n: number, each: number) => {
      for (let i = 0; i < n; i++) (more += each), x.clock.advance(60_000);
    };
    minutes(5, 60_000);
    // It is on the page from its first moment, before it can say how much there is.
    expect(await (await d.handle(new Request("http://127.0.0.1/backup", { headers: { host: "127.0.0.1" } }), "127.0.0.1"))!.json()).toMatchObject({ backup: { going: { done: 0, size: 0 } } });
    minutes(1, 9 * HOUR); // the lid was closed
    minutes(10, 60_000);
    expect(kills).toBe(0);
    minutes(10, 60_000);
    expect(kills).toBe(1);
  } finally {
    Date.now = real;
  }
  expect(readStatus(x.dataDir).trouble).toMatchObject({ why: "not_there" });
});

test("a new place with a new key on the page: backups go on to the old one until the device it was shown to says that it is written down", async () => {
  const { j, door, ask } = core();
  await door({ do: "use", place: disk() });
  await door({ do: "written" });
  await until(async () => (await door()).backup.at === "on");
  mkdirSync(join(root, "disk2"));
  const use = { do: "use", place: { folder: join(root, "disk2") }, fresh: true } as const;
  const b = (await door(use)).backup;
  expect(b).toMatchObject({ at: "passphrase", fresh: true, place: { name: "disk2" }, was: { name: "disk" }, passphrase: expect.any(String) });
  // Another device doesn't have it, and sees that one waits.
  const phone = newPlace();
  addDevice(join(root, "home"), phone, { name: "phone", kind: "client", platform: "ios", computer: "phone" });
  const from = { "x-forwarded-for": "192.168.1.9", authorization: `Bearer ${phone.token}` };
  const onPhone = async (v?: BackupVerb) => (await ask<BackupView>("/backup", v, from)).body;
  expect(await onPhone()).toEqual({ backup: { at: "passphrase", fresh: true, place: (b as { place: object }).place, was: (b as { was: object }).was } } as never);
  // It has a newer one made. What the first screen still shows isn't that one, so its button counts only once it has looked.
  const newer = (await onPhone({ do: "new_passphrase" })).backup as { passphrase: string };
  expect((await door({ do: "written" })).backup).toMatchObject({ at: "passphrase", fresh: true });
  expect(newer.passphrase).not.toBe((b as { passphrase: string }).passphrase);
  expect((await door({ do: "cancel" })).backup).toMatchObject({ at: "on", place: { name: "disk" } });
  await door(use);
  await until(() => !existsSync(join(root, "home", "backup.lock"))); // these jobs aren't really stopped by a kill
  j.hold(true);
  expect((await door({ do: "written" })).backup).toMatchObject({ at: "first", place: { name: "disk2" } });
  j.all.at(-1)!.go();
  await until(async () => (await door()).backup.at === "on");
  expect(readStatus(join(root, "home")).last!.name).toMatch(/^m\/00000001-/);
});

test("a passphrase that waits can be confirmed after a restart or from another device; one that a kill kept from everybody can't", async () => {
  const first = core();
  await first.door({ do: "use", place: disk() });
  await first.c.stop();
  const again = core();
  expect((await again.door()).backup).not.toHaveProperty("passphrase");
  expect((await again.door({ do: "written" })).backup.at).not.toBe("passphrase");
  await until(async () => (await again.door()).backup.at === "on");
  await again.c.stop();
  expect((await newLock(join(root, "home"), { places })).ok).toBe(true); // and killed before it said so
  const third = core();
  expect(await third.door({ do: "written" })).toMatchObject({ backup: { at: "passphrase" }, broke: { why: "failed" } });
  expect((await third.door({ do: "new_passphrase" })).backup).toMatchObject({ passphrase: expect.any(String) });
  expect((await third.door({ do: "written" })).backup.at).toBe("on");
});

test("a passphrase nobody says is written down is asked for once, after a week; so is a new one after that; most files gone is said at once", async () => {
  const x = alone(() => {
    writeStatus(x.dataDir, { last: { at: new Date(x.clock.now()).toISOString(), sent: 1, name: "m/1" }, ...(readStatus(x.dataDir).flaws ? { flaws: readStatus(x.dataDir).flaws! } : {}) });
    return { ok: true };
  });
  const c = readConfig(x.dataDir)!;
  writeConfig(x.dataDir, { ...c, written: false, fresh: "one" });
  await x.days(6);
  expect(x.lines).toEqual([]);
  await x.days(20);
  expect(x.lines).toEqual([waitsWords(undefined, "en")]);
  writeConfig(x.dataDir, { ...c, written: true });
  writeStatus(x.dataDir, { ...readStatus(x.dataDir), flaws: { away: { n: 12, some: ["media/a.jpg"], at: "2026-12-27T03:00:00.000Z" } } });
  await x.days(1);
  expect(x.lines.slice(1)).toEqual([awayWords({ n: 12, some: ["media/a.jpg"] }, "en")]);
  // Backups are off, and a new place waits.
  writeConfig(x.dataDir, { ...c, on: undefined });
  writeFileSync(join(x.dataDir, "backup-next.json"), JSON.stringify({ place: { kind: "disk", name: "New Disk", at: "/y" }, where: { root: "/y" }, began: { n: 0, at: 0 }, master: "", lock: "two" }));
  await x.days(9);
  expect(x.lines.slice(2)).toEqual([waitsWords({ kind: "disk", name: "New Disk", at: "/y" }, "en")]);
});
