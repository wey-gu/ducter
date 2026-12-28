// D1212 (design/backup.md): a whole Ducter's folder into a place and back, with real Logs, over a folder and a bucket of
// our own. The same with real processes killed at every step: packages/cli/test/backup-switch.test.ts.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { PlacePick } from "@ducter/protocol/src/backup.ts";
import { readKeys } from "@ducter/protocol/src/keys.ts";
import { bringBack, type Looked, lookBack } from "../src/backup-back.ts";
import { type EngineOpts, flawsOf, confirmLock, dropNext, newLock, openWhere, readConfig, readMaster, readSaid, readStatus, runBackup, setUpBackup, stopBackups } from "../src/backup-home.ts";
import { type Backup, keyFrom, numberOf, readPiece, Shelf } from "../src/backup-pieces.ts";
import { StoreError } from "../src/backup-store.ts";
import { openLog } from "../src/log.ts";
import { carried, finishReceived, isGarbled, readBundle, writeBundle } from "../src/move-bundle.ts";
import { arrive, comingOf, incomingOf, incomingStand, readReceived, sendLock, settleMove } from "../src/move-state.ts";
import { fakeS3, type FakeS3 } from "./fake-s3.ts";

const DAY = 86_400_000;
let dir: string;
let bucket: FakeS3 | undefined;
const envWas = process.env.DUCTER_SAVED_KEY;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ducter-backup-"));
  night = 0;
  process.env.DUCTER_SAVED_KEY = "file";
  mkdirSync(join(dir, "disk"));
});
afterEach(() => {
  bucket?.stop();
  bucket = undefined;
  if (envWas === undefined) delete process.env.DUCTER_SAVED_KEY;
  else process.env.DUCTER_SAVED_KEY = envWas;
  rmSync(dir, { recursive: true, force: true });
});
const fast: EngineOpts = { share: 1, pieceBytes: 2000, places: { home: "/nonexistent", mounts: "" }, store: { timeoutMs: 2000, tries: 2, waitMs: 5 } };
const folder = (): PlacePick => ({ folder: join(dir, "disk") });
const inBucket = (): PlacePick => ((bucket ??= fakeS3({ page: 9 })), { bucket: { address: bucket.url, bucket: "bk", id: "made-up-id", secret: "made-up-secret", region: "auto" } });

function say(data: string, text: string, n = 1) {
  const log = openLog({ path: join(data, "ducter.db"), persona: "p" });
  for (let i = 0; i < n; i++) log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: `${text} ${i}` } } as never);
  log.close();
}
/** Somebody's Ducter: words, a session's place, files, a small database, a file that never travels. */
function home(name = "home"): string {
  const data = join(dir, name);
  mkdirSync(join(data, "media"), { recursive: true });
  say(data, "记得那扇蓝色的门 the blue door", 40);
  const log = openLog({ path: join(data, "ducter.db"), persona: "p" });
  log.sessionLinks!.put({ taskId: "t1", device: "d1", key: "k1", n: 7 });
  log.close();
  writeFileSync(join(data, "persona.json"), JSON.stringify({ name: "小石" }));
  writeFileSync(join(data, "device-name"), "made-up-computer");
  writeFileSync(join(data, "media", "a.jpg"), Buffer.alloc(5000, 7));
  writeFileSync(join(data, "media", "odd \\ name.txt"), "x");
  writeFileSync(join(data, "empty.json"), "");
  writeFileSync(join(data, "keys.env"), "MADE_UP_API_KEY=not-a-real-one\n");
  writeFileSync(join(data, "agents-seen.json"), "{}");
  const db = new Database(join(data, "other.db"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (1), (2)");
  db.close();
  return data;
}
const events = (data: string) => {
  const db = new Database(join(data, "ducter.db"));
  try {
    return db.query("SELECT * FROM events ORDER BY seq").values();
  } finally {
    db.close();
  }
};
const passphrase = async (data: string, pick: PlacePick, o: Parameters<typeof setUpBackup>[2] = {}) => {
  const r = await setUpBackup(data, pick, { ...fast, now: runs, ...o });
  if (!r.ok) throw new Error(r.why);
  return r.passphrase!;
};
/** Each `run` on a night of its own, up to now: of one day only the last stays. */
let night = 0;
const runs = () => Date.now() - 30 * DAY + night * DAY;
/** What the place holds for this Ducter, read from it. */
async function listsOf(data: string, k = { id: "made-up-id", secret: "made-up-secret" }): Promise<{ name: string; b: Backup }[]> {
  return (await new Shelf(openWhere(readConfig(data)!.on!.where, k, fast), keyFrom(readMaster(data)!)).open()).lists;
}
const run = async (data: string, o: EngineOpts = {}) => {
  night++;
  const at = runs();
  const r = await runBackup(data, { ...fast, now: () => at, ...o });
  if (!r.ok) throw new Error("why" in r ? r.why : "quiet");
  return r;
};
const looked = (r: Looked) => {
  if (!r.ok) throw new Error(r.why);
  return r;
};
/** On another computer: looks, brings one, and lets it in. */
async function back(name: string, pick: PlacePick, words: string, which = 0) {
  const data = join(dir, name);
  mkdirSync(data, { recursive: true });
  const l = looked(await lookBack(data, pick, words, fast));
  const r = await bringBack({ ...fast, now: runs, dataDir: data, at: l.at, passphrase: words, id: l.backups[which]!.id, machine: "another" });
  if (!r.ok) throw new Error(r.why);
  expect(readReceived(data)).toMatchObject({ from: { computer: "made-up-computer", partner: "小石" }, at: l.backups[which]!.at });
  arrive(data, runs());
  settleMove(data);
  return { data, l, r };
}

for (const [where, pick] of [["a folder", folder], ["a bucket", inBucket]] as const)
  test(`a whole Ducter goes to ${where} and comes back the same, and goes on from there`, async () => {
    const data = home();
    const words = await passphrase(data, pick());
    expect(words).toMatch(/^([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/);
    const first = await run(data);
    expect((await run(data)).sent).toBeLessThan(first.sent / 2);
    say(data, "one more");
    await run(data);

    const { data: other, l } = await back("other", pick(), words.toLowerCase().replaceAll("-", " "));
    expect(l.from).toBe("made-up-computer");
    expect(l.backups.map((b) => b.entries)).toEqual([41, 40, 40]);
    expect(events(other)).toEqual(events(data));
    const log = openLog({ path: join(other, "ducter.db"), persona: "p" });
    expect(log.search("蓝色的门").length).toBeGreaterThan(5);
    expect(log.search("one more").map((e) => e.seq)).toContain(41);
    expect(log.sessionLinks!.get("t1")).toMatchObject({ device: "d1", n: 7 });
    log.close();
    for (const f of ["media/a.jpg", "media/odd \\ name.txt", "empty.json", "persona.json"]) expect(readFileSync(join(other, f))).toEqual(readFileSync(join(data, f)));
    const db = new Database(join(other, "other.db"));
    expect(db.query("SELECT x FROM t").values()).toEqual([[1], [2]]);
    db.close();
    expect(readKeys(other).MADE_UP_API_KEY).toBe("not-a-real-one");
    expect(existsSync(join(other, "agents-seen.json"))).toBe(false);

    // It goes on in the same place, and the one it came from, should it still run, stops by itself.
    say(other, "back again");
    expect((await run(other)).name).toStartWith("m/00000004-");
    say(data, "still here after all");
    const before = JSON.stringify(looked(await lookBack(join(dir, "third"), pick(), words, fast)).backups);
    expect(await runBackup(data, fast)).toEqual({ ok: false, why: "another" });
    expect(JSON.stringify(looked(await lookBack(join(dir, "third"), pick(), words, fast)).backups)).toBe(before);
    expect(readStatus(data).trouble).toMatchObject({ why: "another" });
  });

test("an older one brought back goes on from there; the newer ones stay until they are cleared", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await run(data);
  say(data, "a day that will be given up");
  await run(data);
  const { data: other } = await back("other", folder(), words, 1);
  expect(events(other)).toHaveLength(40);
  say(other, "another way on");
  await run(other);
  say(other, "and on");
  await run(other);
  expect(looked(await lookBack(join(dir, "x"), folder(), words, fast)).backups.map((b) => b.entries)).toEqual([42, 41, 41, 40]);
});

test("nothing outside our own folder is ever made, and it holds no name, word or key", async () => {
  const data = home();
  writeFileSync(join(dir, "disk", "somebody's.txt"), "theirs");
  await passphrase(data, folder());
  await run(data);
  expect(readdirSync(join(dir, "disk")).sort()).toEqual(["Ducter Backup", "somebody's.txt"]);
  const root = join(dir, "disk", "Ducter Backup");
  expect(readdirSync(root).sort()).toEqual(["README.txt", "key-copy.json", "key.json", "m", "p"]);
  // Whoever finds it while tidying up can read what it is.
  expect(readFileSync(join(root, "README.txt"), "utf8")).toMatch(/keep this whole folder[^]*请整个留着/);
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    const path = join(root, f);
    if (!statSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    for (const s of ["blue door", "蓝色", "not-a-real-one", "made-up-computer", "a.jpg", readFileSync(join(data, "backup.key"), "utf8").trim()]) expect(bytes.includes(s)).toBe(false);
    expect(statSync(path).mode & 0o077).toBe(0);
  }
});

test("another Ducter's backups are left alone; beside them is a place of its own, and each passphrase finds its own", async () => {
  for (const pick of [folder(), inBucket()]) {
    const [a, b] = [home(`a${"bucket" in pick}`), home(`b${"bucket" in pick}`)];
    const one = await passphrase(a, pick);
    await run(a);
    const refused = await setUpBackup(b, pick, fast);
    expect(refused).toMatchObject({ ok: false, why: "another" });
    expect(Math.abs(Date.parse((refused as { last: string }).last) - Date.now())).toBeLessThan(60_000);
    expect(readConfig(b)).toBeUndefined();
    const two = await passphrase(b, pick, { beside: true });
    say(b, "mine");
    await run(b);
    await run(a);
    const fresh = join(dir, "fresh");
    expect(looked(await lookBack(fresh, pick, one, fast)).backups[0]!.entries).toBe(40);
    expect(looked(await lookBack(fresh, pick, two, fast)).backups[0]!.entries).toBe(41);
    expect(await lookBack(fresh, pick, "ABCD-EFGH-JKMN-PQRS", fast)).toEqual({ ok: false, why: "passphrase" });
  }
});

test("a new passphrase opens everything, the old one no more, and nothing is sent again", async () => {
  const data = home();
  const old = await passphrase(data, folder());
  await run(data);
  const r = await newLock(data, fast);
  if (!r.ok) throw new Error(r.why);
  expect(readConfig(data)!.written).toBe(false);
  expect(await lookBack(join(dir, "x"), folder(), old, fast)).toEqual({ ok: false, why: "passphrase" });
  expect(looked(await lookBack(join(dir, "x"), folder(), r.passphrase, fast)).backups).toHaveLength(1);
  expect((await run(data)).sent).toBeLessThan(3000);
});

test("another place keeps the passphrase the person has; turned off and on again in the same one, it goes on", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await run(data);
  const c = readConfig(data)!;
  writeFileSync(join(data, "backup.json"), JSON.stringify({ ...c, written: true }));
  expect(await setUpBackup(data, inBucket(), fast)).toMatchObject({ ok: true, place: { kind: "bucket", name: "bk" } });
  expect(await passphrase(data, inBucket())).toBeUndefined();
  expect(readKeys(data)).toMatchObject({ DUCTER_BACKUP_KEY_ID: "made-up-id", DUCTER_BACKUP_SECRET: "made-up-secret" });
  await run(data);
  expect(looked(await lookBack(join(dir, "x"), inBucket(), words, fast)).backups).toHaveLength(1);
  stopBackups(data);
  expect(readConfig(data)).toMatchObject({ left: { place: { name: "bk" } } });
  expect(readKeys(data)).toEqual({ MADE_UP_API_KEY: "not-a-real-one" });
  expect(await runBackup(data, fast)).toEqual({ ok: false, quiet: true });
  expect(await setUpBackup(data, folder(), fast)).toEqual({ ok: true, place: { kind: "folder", name: "disk", at: join(readConfig(data)!.on!.place.at), here: true } });
  expect((await run(data)).name).toStartWith("m/00000002-");
});

test("a try at a place that isn't good changes nothing", async () => {
  const data = home();
  await passphrase(data, folder());
  await run(data);
  const was = readFileSync(join(data, "backup.json"), "utf8");
  const b = (inBucket() as { bucket: Record<string, string> }).bucket;
  const tries: [PlacePick, string][] = [
    [{ bucket: { ...b, secret: "wrong" } as never }, "key_refused"],
    [{ bucket: { ...b, bucket: "nope" } as never }, "no_bucket"],
    [{ bucket: { ...b, address: "http://127.0.0.1:9" } as never }, "unreachable"],
    [{ bucket: { ...b, address: "what is this" } as never }, "bad_place"],
    [{ folder: join(dir, "not there") }, "not_there"],
    [{ folder: "relative/path" }, "bad_place"],
    [{ folder: join(data, "media") }, "bad_place"],
    [{ folder: join(data, "persona.json") }, "bad_place"],
    [{ offer: "gone" }, "not_there"],
  ];
  if (process.getuid?.() !== 0) {
    mkdirSync(join(dir, "closed"), { mode: 0o500 });
    tries.push([{ folder: join(dir, "closed") }, "not_allowed"]);
  }
  for (const [pick, why] of tries) expect({ pick, r: await setUpBackup(data, pick, fast) }).toMatchObject({ pick, r: { ok: false, why } });
  chmodSync(join(dir, "closed"), 0o700);
  expect(readFileSync(join(data, "backup.json"), "utf8")).toBe(was);
  expect(readKeys(data)).toEqual({ MADE_UP_API_KEY: "not-a-real-one" });
  expect(existsSync(join(dir, "not there"))).toBe(false);
});

test("a disk that isn't plugged in: said since when, nothing made where it was, and fine again when it is back", async () => {
  const data = home();
  await passphrase(data, folder());
  const last = (await run(data)).at;
  renameSync(join(dir, "disk"), join(dir, "drawer"));
  mkdirSync(join(dir, "disk")); // on Linux the empty folder it was mounted on stays
  const now = Date.now();
  for (let d = 1; d <= 8; d++) expect(await runBackup(data, { ...fast, now: () => now + d * DAY })).toEqual({ ok: false, why: "not_there" });
  expect(readdirSync(join(dir, "disk"))).toEqual([]);
  expect(readStatus(data)).toMatchObject({ last: { at: last }, trouble: { why: "not_there", since: new Date(now + DAY).toISOString() } });
  expect(readStatus(data).trouble!.days).toHaveLength(8);
  rmSync(join(dir, "disk"), { recursive: true });
  renameSync(join(dir, "drawer"), join(dir, "disk"));
  await run(data);
  expect(readStatus(data).trouble).toBeUndefined();
});

test("what the person has forgotten leaves the backups the next night, all of them", async () => {
  const data = home();
  const words = await passphrase(data, inBucket());
  await run(data);
  say(data, "later");
  await run(data);
  const log = openLog({ path: join(data, "ducter.db"), persona: "p" });
  log.forgetIn!(12, { text: "" } as never);
  log.close();
  // Cut off between the backup and the forgetting: the next one does it.
  let n = 0;
  await runBackup(data, { ...fast, step: (s) => (s.startsWith("put") && ++n > 4 ? Promise.reject(new Error("cut")) : undefined) });
  await run(data);
  for (const [i, b] of looked(await lookBack(join(dir, "x"), inBucket(), words, fast)).backups.entries()) {
    const { data: other } = await back(`other${i}`, inBucket(), words, i);
    expect(JSON.parse(events(other)[11]![6] as string)).toEqual({ text: "" });
    expect(events(other)).toHaveLength(b.entries);
  }
  expect((await run(data)).sent).toBeLessThan(3000);
});

test("a full disk here, a store that breaks off, and a backup with nothing of it left: nothing arrives, and the place stays as it was", async () => {
  const data = home();
  const words = await passphrase(data, inBucket());
  await run(data);
  const x = join(dir, "x");
  mkdirSync(x);
  const l = looked(await lookBack(x, inBucket(), words, fast));
  const bring = (o: Partial<Parameters<typeof bringBack>[0]> = {}) => bringBack({ ...fast, dataDir: x, at: l.at, passphrase: words, id: l.backups[0]!.id, ...o });
  expect(await bring({ freeBytes: 1000 })).toMatchObject({ ok: false, why: "no_space", free: 1000 });
  expect(await bring({ passphrase: "ABCD-EFGH-JKMN-PQRS" })).toEqual({ ok: false, why: "passphrase" });
  const all = bucket!.all;
  const every = [...all];
  for (const k of [...all.keys()]) if (k.startsWith("ducter-backup/p/")) all.delete(k);
  expect(await bring()).toEqual({ ok: false, why: "damaged" });
  for (const [k, v] of every) all.set(k, v);
  let n = 0;
  bucket!.refuse = () => (++n > 6 ? [503, "SlowDown"] : undefined);
  expect(await bring()).toEqual({ ok: false, why: "unreachable" });
  bucket!.refuse = undefined;
  expect(await bring({ still: () => false })).toEqual({ ok: false, why: "not_empty" });
  expect([existsSync(incomingOf(x)), existsSync(`${incomingOf(x).replace(/incoming$/, "coming")}`)]).toEqual([false, false]);
  expect(await bring()).toMatchObject({ ok: true, events: 40 });
  // Never over somebody's.
  expect(await bringBack({ ...fast, dataDir: data, at: l.at, passphrase: words, id: l.backups[0]!.id })).toEqual({ ok: false, why: "not_empty" });
});

test("a moved Ducter goes on with its backups; the folder it left, and a second try at once, do nothing", async () => {
  const data = home();
  await passphrase(data, inBucket());
  await run(data);
  const [one, two] = await Promise.all([runBackup(data, { ...fast, now: runs }), runBackup(data, { ...fast, now: runs })]);
  expect([one.ok, two]).toEqual([true, { ok: false, quiet: true }]);
  writeFileSync(join(data, "move-held.json"), "{}");
  expect(await runBackup(data, fast)).toEqual({ ok: false, quiet: true });
  rmSync(join(data, "move-held.json"));
  // Held while one is being made: it stops there.
  let n = 0;
  say(data, "x".repeat(200), 60);
  expect(await runBackup(data, { ...fast, step: (s) => void (s.startsWith("put") && ++n === 3 && writeFileSync(join(data, "move-held.json"), "{}")) })).toEqual({ ok: false, quiet: true });
  rmSync(join(data, "move-held.json"));
  renameSync(data, join(dir, "moved"));
  expect((await run(join(dir, "moved"))).name).toStartWith("m/00000003-");
});

test("a night asks for nothing again but the key and a little to read back: a drive may keep the rest in the cloud", async () => {
  const data = home();
  await passphrase(data, inBucket());
  for (let i = 0; i < 4; i++) await run(data);
  const asked: string[] = [];
  bucket!.refuse = (m, k) => void (m === "GET" && k && asked.push(k));
  await run(data);
  bucket!.refuse = undefined;
  const [mine] = (await listsOf(data)).map((x) => `ducter-backup/${x.name}`);
  expect(asked.filter((k) => !k.includes("/p/")).sort()).toEqual(["ducter-backup/key-copy.json", "ducter-backup/key.json", mine!, mine!, mine!].sort()); // is the number free, and did it arrive, twice: for the night to count, and before anything is cleared
  expect(asked.filter((k) => k.includes("/p/")).length).toBeLessThan(4);
});

test("a file that is as it was isn't read, one that grew is", async () => {
  const data = home();
  await passphrase(data, folder());
  await run(data);
  const f = join(data, "media", "a.jpg");
  const st = statSync(f);
  writeFileSync(f, Buffer.alloc(5000, 8));
  utimesSync(f, st.atime, st.mtime);
  expect((await run(data)).sent).toBeLessThan(3000);
  writeFileSync(f, Buffer.from(Array.from({ length: 9000 }, (_, i) => (i * 7919) % 251)));
  expect((await run(data)).sent).toBeGreaterThan(300);
});

// ---------- what a review found (each of these lost something while saying all was well) ----------

const root = () => join(dir, "disk", "Ducter Backup");
const ls = (sub: string) => (existsSync(join(root(), sub)) ? readdirSync(join(root(), sub)).sort() : []);
const NIGHT0 = Date.parse("2026-11-01T03:00:00Z");
const nightOf = (data: string, day: number, o: EngineOpts = {}) => runBackup(data, { ...fast, now: () => NIGHT0 + day * DAY, ...o });
/** Files there get the age their night would have given them. */
const agedTo = (day: number) => {
  for (const sub of ["m", "p"]) for (const f of ls(sub)) if (statSync(join(root(), sub, f)).mtimeMs > NIGHT0 + 200 * DAY || day < 0) utimesSync(join(root(), sub, f), 0, (NIGHT0 + Math.abs(day) * DAY) / 1000);
};
/** Every backup that is offered comes back; how many. */
async function allComeBack(words: string, pick = folder()): Promise<number> {
  const l = looked(await lookBack(join(dir, "x"), pick, words, fast));
  for (const b of l.backups) {
    const r = await bringBack({ ...fast, dataDir: join(dir, `all${++many}`), at: l.at, passphrase: words, id: b.id });
    expect([r.ok, r.ok && r.missing, b.missing]).toEqual([true, undefined, undefined]);
  }
  return l.backups.length;
}
let many = 0;

test("a list kept here that went bad, or is of before a move, never costs a backup there", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  for (const day of [0, 10, 20, 29, 30]) say(data, `day ${day}`, 3), await nightOf(data, day), agedTo(-day);
  const cache = readdirSync(join(data, "backup-work")).find((f) => f.startsWith("lists-"))!;
  for (const f of readdirSync(join(data, "backup-work", cache))) writeFileSync(join(data, "backup-work", cache, f), "x");
  const before = ls("m");
  expect((await nightOf(data, 31)).ok).toBe(true);
  expect(ls("m")).toHaveLength(before.length + 1);
  await allComeBack(words);
  // Another one with the same key wrote a list anew meanwhile (what was forgotten there): the old one here is no word for what to delete.
  const list = join(root(), "m", ls("m")[0]!);
  const shelf = await new Shelf(openWhere({ root: root() }, undefined), keyFrom(readMaster(data)!)).open();
  const b = shelf.lists.at(-1)!;
  const photo = b.b.files.find((f) => f.path === "media/a.jpg")!;
  const fresh = `p/${"ab".repeat(32)}`;
  writeFileSync(join(root(), fresh), "put by another");
  utimesSync(join(root(), fresh), 0, NIGHT0 / 1000);
  photo.pieces = [fresh];
  photo.sealed = [14];
  await shelf.putList(b.name, b.b);
  expect(statSync(list).size).toBeGreaterThan(100);
  await nightOf(data, 32);
  expect(existsSync(join(root(), fresh))).toBe(true);
});

test("one piece of the Log cut short there is sent again the next night; one changed at its full size, within the days it takes to read all back", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  const [{ b }] = (await listsOf(data)) as [{ b: Backup }];
  const [one, two] = [join(root(), b.log.parts[0]!.piece), join(root(), b.log.parts[1]!.piece)];
  writeFileSync(one, "");
  expect(looked(await lookBack(join(dir, "x"), folder(), words, fast)).backups.map((x) => x.missing)).toEqual([b.log.parts[0]!.to]);
  await nightOf(data, 1);
  expect(await allComeBack(words)).toBe(2);
  const was = readFileSync(two);
  const bad = Uint8Array.from(was, (x, i) => (i === 50 ? x ^ 1 : x));
  writeFileSync(two, bad);
  let day = 1;
  while (!readFileSync(two).equals(was) && readFileSync(two).equals(bad)) expect((await nightOf(data, ++day)).ok && day).toBeLessThan(30);
  await allComeBack(words);
});

test("what can't be read here is left out as it last was, said by name, and stops nothing", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  // Saved sign-ins without the key that opens them, and a folder that is closed.
  mkdirSync(join(data, "saved"));
  writeFileSync(join(data, "saved", "vault.enc"), "{}");
  const closed = process.getuid?.() !== 0;
  if (closed) chmodSync(join(data, "media"), 0);
  say(data, "this has to go along");
  const r = await nightOf(data, 1);
  if (closed) chmodSync(join(data, "media"), 0o700);
  expect(r.ok).toBe(true);
  expect(readStatus(data).trouble).toBeUndefined();
  const some = closed ? ["media/", "saved/vault.enc"] : ["saved/vault.enc"];
  expect(flawsOf(readStatus(data), NIGHT0 + DAY)!.skipped!.some.sort()).toEqual(some);
  const l = looked(await lookBack(join(dir, "x"), folder(), words, fast));
  expect(l.backups.map((x) => [x.entries, x.without])).toEqual([[41, 1], [40, undefined]]); // the photos are there from the night before
  const { data: other, r: back1 } = await back("other", folder(), words);
  expect(back1.without).toEqual({ n: 1, some: ["saved/vault.enc"] });
  expect(readFileSync(join(other, "media", "a.jpg"))).toEqual(readFileSync(join(data, "media", "a.jpg")));
  rmSync(join(data, "saved"), { recursive: true });
  await nightOf(data, 2);
  expect(flawsOf(readStatus(data), NIGHT0 + 2 * DAY)).toBeUndefined();
});

test("a photo that is gone here and went bad there: the older backups are without it and say so, and all come back", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  const piece = (await listsOf(data))[0]!.b.files.find((f) => f.path === "media/a.jpg")!.pieces[0]!;
  rmSync(join(data, "media", "a.jpg"));
  writeFileSync(join(root(), piece), "rot");
  // On a new computer before Ducter here had a chance: everything else comes back.
  expect((await back("early", folder(), words)).r.without).toEqual({ n: 1, some: ["media/a.jpg"] });
  for (const day of [1, 2, 3, 4]) expect((await nightOf(data, day)).ok).toBe(true);
  expect(flawsOf(readStatus(data), NIGHT0 + 4 * DAY)).toEqual({ lost: { n: 1, some: ["media/a.jpg"] } });
  expect(looked(await lookBack(join(dir, "x"), folder(), words, fast)).backups.map((x) => x.without)).toEqual([undefined, undefined, undefined, undefined, 1]);
  await allComeBack(words);
  expect(existsSync(join(root(), piece))).toBe(false);
});

test("what is to be forgotten leaves also where a piece is bad, and what a night that was cut off left", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  say(data, "said on the second day", 30);
  await nightOf(data, 1, { step: (s) => (s.startsWith("put m/") ? Promise.reject(new Error("cut")) : undefined) });
  const [{ b }] = (await listsOf(data)) as [{ b: Backup }];
  writeFileSync(join(root(), b.log.parts[0]!.piece), "rot");
  const log = openLog({ path: join(data, "ducter.db"), persona: "p" });
  for (const seq of [2, 60]) log.forgetIn!(seq, { text: "" } as never);
  log.close();
  expect((await nightOf(data, 2)).ok).toBe(true);
  expect(readStatus(data).forgotOnce).toEqual({ n: 2, seq: 60 }); // and once more the next night, for what a late listing hid
  const key = keyFrom(readMaster(data)!);
  const store = openWhere({ root: root() }, undefined);
  const { readPiece } = await import("../src/backup-pieces.ts");
  for (const p of ls("p")) for (const line of (await readPiece(store, key, `p/${p}`)).toString().split("\n")) if (/^\[(2|60),"/.test(line)) expect(JSON.parse(line)[6]).toBe('{"text":""}');
  expect(await allComeBack(words)).toBe(2);
});

test("only what has our own form is ours: anything else there is neither counted nor deleted", async () => {
  const data = home();
  await passphrase(data, folder());
  await nightOf(data, 0);
  const theirs = ["p/family.jpg", "m/desktop.ini", "m/00000001-abc (conflicted copy)", `p/${"a".repeat(63)}`, "m/00000NaN-4f0c6f824615"];
  for (const f of theirs) writeFileSync(join(root(), f), "x"), utimesSync(join(root(), f), 0, 1e9);
  expect(((await nightOf(data, 40)) as { name: string }).name).toMatch(/^m\/00000002-/);
  expect(theirs.filter((f) => !existsSync(join(root(), f)))).toEqual([]);
  expect(readStatus(data).flaws).toBeUndefined();
});

test("a link in our folder is not ours: what it leads to is neither read nor deleted", async () => {
  const data = home();
  await passphrase(data, folder());
  await nightOf(data, 0);
  mkdirSync(join(dir, "elsewhere"));
  const target = join(dir, "elsewhere", "b".repeat(64));
  writeFileSync(target, "theirs");
  utimesSync(target, 0, 1e9);
  const { symlinkSync } = await import("node:fs");
  symlinkSync(target, join(root(), "p", "b".repeat(64)));
  expect((await nightOf(data, 40)).ok).toBe(true);
  expect(readFileSync(target, "utf8")).toBe("theirs");
  renameSync(join(root(), "p"), join(dir, "elsewhere", "p"));
  symlinkSync(join(dir, "elsewhere", "p"), join(root(), "p"));
  const all = readdirSync(join(dir, "elsewhere", "p"));
  expect((await nightOf(data, 41)).ok).toBe(false);
  expect(readdirSync(join(dir, "elsewhere", "p"))).toEqual(all);
});

test("started from an older one, the newest of the one it was stays for four weeks more", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  for (const day of [0, 1]) say(data, `day ${day}`, 5), await nightOf(data, day), agedTo(-day);
  const newest = ls("m").at(-1)!;
  const { data: other } = await back("other", folder(), words, 1);
  for (let day = 1.1; day < 28; day += 3) say(other, "on"), expect((await nightOf(other, day)).ok).toBe(true), agedTo(-day);
  expect(ls("m")).toContain(newest);
  await allComeBack(words);
  for (let day = 29; day < 70; day += 5) await nightOf(other, day), agedTo(-day);
  expect(ls("m")).not.toContain(newest);
});

const KEYS = ["key.json", "key-copy.json"];
test("a bucket whose key was taken away is still somebody's; its own Ducter puts the key back", async () => {
  const [a, b] = [home("a"), home("b")];
  const words = await passphrase(a, inBucket());
  await run(a);
  for (const f of KEYS) bucket!.all.delete(`ducter-backup/${f}`);
  expect(await setUpBackup(b, inBucket(), fast)).toMatchObject({ ok: false, why: "another" });
  expect(await lookBack(join(dir, "x"), inBucket(), words, fast)).toEqual({ ok: false, why: "damaged" });
  await passphrase(b, inBucket(), { beside: true });
  expect(Object.keys(readConfig(b)!.on!.where)).toEqual(["bucket"]);
  expect((readConfig(b)!.on!.where as { bucket: { prefix: string } }).bucket.prefix).toBe("ducter-backup-2/");
  await run(b);
  await run(a);
  expect(await allComeBack(words, inBucket())).toBe(2);
  // Cut short instead: the same. One of the two is enough, and without either it is never called a wrong passphrase.
  bucket!.all.set("ducter-backup/key.json", { bytes: new Uint8Array(10), at: 0 });
  expect(await allComeBack(words, inBucket())).toBe(2);
  bucket!.all.set("ducter-backup/key-copy.json", { bytes: new Uint8Array(10), at: 0 });
  expect(await lookBack(join(dir, "x"), { bucket: { ...(inBucket() as { bucket: object }).bucket } } as PlacePick, "AAAA-AAAA-AAAA-AAAA", fast)).toMatchObject({ ok: false, why: "damaged" });
  await run(a);
  expect(await allComeBack(words, inBucket())).toBe(3);
});

test("a listing that is late: no number is used twice, and nothing the hidden backup needs is deleted", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  for (const day of [0, 1, 2]) say(data, `day ${day}`, 9), await nightOf(data, day), agedTo(-day);
  const hidden = ls("m").at(-1)!;
  const was = readFileSync(join(root(), "m", hidden));
  const late: EngineOpts = { over: (s) => ({ ...s, list: async (p) => (await s.list(p)).filter((x) => !x.name.endsWith(hidden)) }) };
  for (const forgets of [false, true]) {
    // Also with nothing left here to say what was there.
    if (forgets) rmSync(join(data, "backup-work"), { recursive: true }), writeFileSync(join(data, "backup-status.json"), "{}");
    const r = await nightOf(data, 12, late);
    expect(r.ok && numberOf(r.name)).toBeGreaterThan(3 + Number(forgets));
    expect(readFileSync(join(root(), "m", hidden))).toEqual(was);
  }
  await allComeBack(words);
});

test("after a power cut, or with an older copy of this folder, it goes on by itself; beside is always a folder of its own", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  const { cpSync } = await import("node:fs");
  cpSync(data, `${data}.older`, { recursive: true });
  say(data, "lost with the power", 9);
  await nightOf(data, 1);
  rmSync(data, { recursive: true });
  renameSync(`${data}.older`, data);
  say(data, "said since", 2);
  const all = ls("m");
  const r = await nightOf(data, 2);
  expect(r.ok && numberOf(r.name)).toBe(3);
  expect(ls("m")).toEqual(expect.arrayContaining(all));
  expect(looked(await lookBack(join(dir, "x"), folder(), words, fast)).backups.map((b) => b.entries)).toEqual([42, 49, 40]);
  await allComeBack(words);
  const beside = await setUpBackup(data, folder(), { ...fast, beside: true });
  expect(beside).toMatchObject({ ok: true, place: { at: join(realpathSync(dir), "disk", "Ducter Backup 2") } });
  expect((await nightOf(data, 3)).ok).toBe(true);
  expect(readdirSync(join(dir, "disk", "Ducter Backup 2", "m"))).toHaveLength(1);
});

test("the bucket it has with a new key: only the key changes", async () => {
  const data = home();
  await passphrase(data, inBucket());
  await run(data);
  writeFileSync(join(data, "backup.json"), JSON.stringify({ ...readConfig(data)!, written: true }));
  const before = { config: readConfig(data), all: bucket!.all };
  const old = bucket!;
  bucket = fakeS3({ page: 9, secret: "another-made-up-secret" });
  for (const [k, v] of old.all) bucket.all.set(k, v);
  old.stop();
  const c = readConfig(data)!;
  (c.on!.where as { bucket: { endpoint: string } }).bucket.endpoint = bucket.url;
  writeFileSync(join(data, "backup.json"), JSON.stringify(c));
  expect(await runBackup(data, fast)).toEqual({ ok: false, why: "key_refused" });
  const b = (inBucket() as { bucket: Record<string, string> }).bucket;
  expect(await setUpBackup(data, { bucket: { ...b, address: bucket.url, secret: "another-made-up-secret" } as never }, fast)).toMatchObject({ ok: true, place: { name: "bk" } });
  expect(readConfig(data)!.lock).toBe(before.config!.lock);
  expect(readStatus(data)).toMatchObject({ last: { name: expect.any(String) } });
  expect(readSaid(data).tell).toBeUndefined();
  expect((await run(data)).name).toStartWith("m/00000002-");
});

test("two brought to one folder at once: one of them, whole", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  for (let i = 0; i < 20; i++) writeFileSync(join(data, "media", `f${i}.jpg`), `photo ${i}`);
  await nightOf(data, 0);
  const to = join(dir, "to");
  const l = looked(await lookBack(to, folder(), words, fast));
  const bring = () => bringBack({ ...fast, dataDir: to, at: l.at, passphrase: words, id: l.backups[0]!.id });
  const [one, two] = await Promise.all([bring(), bring()]);
  expect([one.ok, two]).toEqual([true, { ok: false, why: "busy" }]);
  expect(readdirSync(join(incomingOf(to), "media")).sort()).toEqual(readdirSync(join(data, "media")).sort());
  expect(readdirSync(dir).filter((f) => f.endsWith(".lock"))).toEqual([]);
});

test("a full disk here is this computer's, whatever fails first, and no error gets away without a word", async () => {
  const data = home();
  await passphrase(data, folder());
  const full = () => Promise.reject(Object.assign(new Error("no space left on device, write"), { code: "ENOSPC" }));
  expect(await nightOf(data, 0, { step: full })).toEqual({ ok: false, why: "no_space" });
  // Before anything is tried: a file where the folder has to be.
  rmSync(join(data, "backup-work"), { recursive: true });
  writeFileSync(join(data, "backup-work"), "");
  expect(await nightOf(data, 0)).toEqual({ ok: false, why: "failed" });
  expect(readStatus(data).trouble).toMatchObject({ why: "failed", tries: 2 });
});

test("a newer one that can't be read is said when bringing one back", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  say(data, "one more");
  await nightOf(data, 1);
  const newest = join(root(), "m", ls("m").at(-1)!);
  writeFileSync(newest, "rot");
  utimesSync(newest, 0, (NIGHT0 + DAY) / 1000);
  expect(looked(await lookBack(join(dir, "x"), folder(), words, fast))).toMatchObject({ unread: new Date(NIGHT0 + DAY).toISOString(), backups: [{ entries: 40 }] });
});

/** Does this passphrase open the place as it is now? */
const opens = async (words: string, pick = folder()) => (await lookBack(join(dir, "nobody"), pick, words, fast)).ok;

test("a new passphrase, wherever it is cut off or its answer lost: the one the person has goes on opening everything", async () => {
  const data = home();
  const had = await passphrase(data, folder());
  confirmLock(data);
  await run(data);
  // Each thing asked of the place on the way: refused before it is done, or done and the answer lost, or killed there.
  for (const how of ["refused", "lost", "killed"] as const)
    for (let at = 0; at < 4; at++) {
      let n = 0;
      const on = async <T>(f: () => Promise<T>): Promise<T> => {
        if (n++ !== at) return f();
        if (how !== "refused") await f();
        return how === "killed" ? new Promise<never>(() => {}) : Promise.reject(new StoreError("unreachable", "made up"));
      };
      const over: EngineOpts["over"] = (st) => ({ ...st, get: (x) => on(() => st.get(x)), put: (x, b) => on(() => st.put(x, b)) });
      const r = await Promise.race([newLock(data, { ...fast, over }), Bun.sleep(150)]);
      if (how === "killed") rmSync(join(data, "backup-key.lock"), { force: true });
      expect(r?.ok ?? false).toBe(false);
      expect(await opens(had)).toBe(true);
      if (how !== "killed") expect(readConfig(data)!.written).toBe(true); // as if nothing had been asked
      await run(data);
      expect(await opens(had)).toBe(true);
    }
  // Made, and not said to be written down: both. Written down: only the new one, from the next night on.
  const r = await newLock(data, fast);
  if (!r.ok) throw new Error(r.why);
  for (const nights of [0, 1]) {
    if (nights) await run(data);
    expect([await opens(had), await opens(r.passphrase), readConfig(data)!.written]).toEqual([true, true, false]);
  }
  expect(readSaid(data).tell).toBeUndefined();
  confirmLock(data);
  expect(readSaid(data).tell).toEqual({ what: "passphrase" });
  await run(data);
  expect([await opens(had), await opens(r.passphrase)]).toEqual([false, true]);
}, 20_000);

test("a night under way, or an older copy of the home, never takes a new passphrase back", async () => {
  const data = home();
  const had = await passphrase(data, folder());
  confirmLock(data);
  await run(data);
  cpSync(data, join(dir, "copy"), { recursive: true, preserveTimestamps: true });
  let steps = 0;
  await run(data, { step: () => void steps++ });
  let words = had;
  const change = async () => {
    const r = await newLock(data, fast);
    if (!r.ok) throw new Error(r.why);
    confirmLock(data);
    words = r.passphrase;
  };
  for (let at = 1; at <= Math.min(steps, 6); at++) {
    let n = 0;
    let changed: Promise<void> | undefined;
    // Another process: where the night has the key file in hand, it waits for it.
    await run(data, { step: async () => void (++n === at && (await Promise.race([(changed = change()), Bun.sleep(200)]))) });
    await changed;
    expect(await opens(words)).toBe(true);
  }
  // The folder as it was before all of them: its night leaves the way in that the person has now.
  rmSync(data, { recursive: true });
  renameSync(join(dir, "copy"), data);
  await run(data);
  expect(await opens(words)).toBe(true);
}, 20_000);

test("links and names: media on a larger disk goes along, any other link is named, and nothing else is left out without a word", async () => {
  const data = home();
  const far = join(dir, "far");
  mkdirSync(far);
  renameSync(join(data, "media"), join(far, "media"));
  symlinkSync(join(far, "media"), join(data, "media"));
  renameSync(join(data, "keys.env"), join(far, "keys.env"));
  symlinkSync(join(far, "keys.env"), join(data, "keys.env"));
  symlinkSync(join(far, "media", "a.jpg"), join(far, "media", "again.jpg"));
  symlinkSync(dir, join(data, "round"));
  const mine = ["apps/diary/2026.log", "apps/diary/door.lock", "apps/diary/half.tmp", "apps/site/.git/HEAD", "apps/site/node_modules/own/index.js"];
  for (const f of [...mine, "apps/shop/package.json", "apps/shop/node_modules/x/index.js"]) mkdirSync(join(data, f, ".."), { recursive: true }), writeFileSync(join(data, f), f);
  const db = new Database(join(data, "apps/diary/notes.db"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (7)");
  const words = await passphrase(data, folder());
  await run(data);
  const named = ["media/again.jpg", "round"];
  expect(flawsOf(readStatus(data), Date.now())?.skipped).toEqual({ n: 2, some: named });
  const { data: other } = await back("other", folder(), words);
  // A move takes the same, and says the same.
  const file = join(dir, "one.ducter");
  const w = await writeBundle({ dataDir: data, out: file, passphrase: "made-up-passphrase", from: { computer: "a", os: "linux", partner: "P" }, goes: [], redo: [], stays: [], notes: [], includeBrowser: false });
  expect(w.ok && w.manifest.without).toEqual(named);
  const moved = await readBundle({ dataDir: join(dir, "moved"), file, passphrase: "made-up-passphrase", machine: "another" });
  expect(moved).toMatchObject({ ok: true, without: { n: 2, some: named } });
  db.close();
  for (const at of [other, incomingOf(join(dir, "moved"))]) {
    for (const f of ["media/a.jpg", "keys.env", "apps/shop/package.json", ...mine]) expect(readFileSync(join(at, f))).toEqual(readFileSync(join(data, f)));
    expect(existsSync(join(at, "apps/shop/node_modules"))).toBe(false); // its package.json brings them back
    const there = new Database(join(at, "apps/diary/notes.db"));
    expect(there.query("SELECT x FROM t").values()).toEqual([[7]]);
    there.close();
  }
  // The larger disk isn't plugged in: what was there stays in the backups as it last was, and that is said.
  renameSync(far, `${far}-away`);
  await run(data);
  expect(flawsOf(readStatus(data), Date.now())?.skipped?.some).toContain("media");
  expect((await listsOf(data))[0]!.b.files.map((f) => f.path)).toContain("media/a.jpg");
}, 20_000);

test("two folders one passphrase opens: both are offered with their computer, each brings its own back, and a folder that is named is the one", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  confirmLock(data);
  await run(data);
  cpSync(data, join(dir, "second"), { recursive: true });
  const second = join(dir, "second");
  writeFileSync(join(second, "device-name"), "the other one");
  say(second, "only here", 3);
  await passphrase(second, folder(), { beside: true });
  await run(second);
  const l = looked(await lookBack(join(dir, "x"), folder(), words, fast));
  expect([l, ...(l.more ?? [])].map((f) => [f.from, f.at.place.at.split("/").at(-1), f.backups[0]!.entries])).toEqual([["the other one", "Ducter Backup 2", 43], ["made-up-computer", "Ducter Backup", 40]]);
  const first = l.more![0]!;
  expect(await bringBack({ ...fast, dataDir: join(dir, "x"), at: first.at, passphrase: words, id: first.backups[0]!.id, machine: "another" })).toMatchObject({ ok: true, events: 40 });
  for (const [name, from] of [["Ducter Backup", "made-up-computer"], ["Ducter Backup 2", "the other one"]]) expect(looked(await lookBack(join(dir, "y"), { folder: join(dir, "disk", name!) }, words, fast))).toMatchObject({ from });
  expect(looked(await lookBack(join(dir, "y"), { folder: join(dir, "disk", "Ducter Backup") }, words, fast)).more).toBeUndefined();
});

test("a name this disk can't hold, or has already, costs that file and nothing else", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  const { name } = await run(data);
  const shelf = await new Shelf(openWhere({ root: root() }, undefined), keyFrom(readMaster(data)!)).open();
  const { b } = shelf.lists[0]!;
  const a = b.files.find((f) => f.path === "media/a.jpg")!;
  // As a disk that tells more names apart gives them: too long here, a file where a folder is, and (on a Mac) one that differs by case.
  const odd = [`media/${"n".repeat(300)}.jpg`, "media/a.jpg/inside.txt", "media/A.jpg"];
  b.files.push(...odd.map((path) => ({ ...a, path })));
  await shelf.putList(name, b);
  const { data: other, r } = await back("other", folder(), words);
  const lost = odd.slice(0, readdirSync(join(other, "media")).includes("A.jpg") ? 2 : 3);
  expect(r).toMatchObject({ without: { n: lost.length, some: lost } });
  expect(readFileSync(join(other, "media", "a.jpg"))).toEqual(readFileSync(join(data, "media", "a.jpg")));
});

test("a sign-in that can't be locked here is left out and said, never left open; a move stops instead", () => {
  for (const backup of [true, false]) {
    const target = join(dir, `new-${backup}`);
    const staging = comingOf(target);
    mkdirSync(join(staging, "saved"), { recursive: true });
    openLog({ path: join(staging, "ducter.db"), persona: "p" }).close();
    writeFileSync(join(staging, "saved", "key"), "not a key"); // as a keychain that says no
    writeFileSync(join(staging, "saved", "vault.enc"), "open words");
    const about = { createdAt: new Date().toISOString(), from: { computer: "a", os: "linux", partner: "P" }, log: { events: 0, last: { seq: 0, hash: "" } }, redo: [] };
    const without: string[] = [];
    const r = finishReceived({ target, staging, about, saved: ["saved/vault.enc"], without, taken: () => false, ...(backup ? { backup } : {}) });
    expect(r.ok).toBe(backup);
    if (!backup) continue;
    expect(without).toEqual(["saved/vault.enc"]);
    expect(readReceived(target)?.without).toEqual({ n: 1, some: ["saved/vault.enc"] });
    expect(existsSync(join(incomingOf(target), "saved", "vault.enc"))).toBe(false);
  }
});

test("a file another one is put in place of while it is read is one of the two, never both", async () => {
  const data = home();
  const path = join(data, "big.json");
  const [one, two] = ["1", "2"].map((x) => Buffer.from(x.repeat(9000)));
  const words = await passphrase(data, folder());
  let night_ = 0;
  // Put in place of it, or written into it, at every moment of the night there is.
  for (const how of ["renamed", "written into"] as const)
    for (let at = 1; at < 40; at += 3) {
      writeFileSync(path, one!);
      let n = 0;
      const step = () => {
        if (++n !== at) return;
        if (how === "renamed") writeFileSync(`${path}.new`, two!), renameSync(`${path}.new`, path);
        else writeFileSync(path, two!);
      };
      expect((await nightOf(data, ++night_, { step })).ok).toBe(true);
      const { b } = (await listsOf(data))[0]!;
      const f = b.files.find((x) => x.path === "big.json")!;
      const shelf = new Shelf(openWhere({ root: root() }, undefined), keyFrom(readMaster(data)!));
      const got = Buffer.concat(await Promise.all(f.pieces.map((p) => readPiece(shelf.store, shelf.key, p))));
      expect([one!, two!].some((x) => x.equals(got))).toBe(true);
    }
  await allComeBack(words);
}, 30_000);

test("other bytes with the same size and time are seen", async () => {
  const data = home();
  await passphrase(data, folder());
  const path = join(data, "media", "a.jpg");
  utimesSync(path, 1000, 1000);
  await run(data);
  writeFileSync(path, Buffer.alloc(5000, 8));
  utimesSync(path, 1000, 1000);
  await run(data);
  const { b } = (await listsOf(data))[0]!;
  const store = openWhere({ root: root() }, undefined);
  expect((await readPiece(store, keyFrom(readMaster(data)!), b.files.find((f) => f.path === "media/a.jpg")!.pieces[0]!))[0]).toBe(8);
});

test("a home that can't be listed is a night that failed, not one with nothing in it", async () => {
  if (process.getuid?.() === 0) return;
  const data = home();
  await passphrase(data, folder());
  await run(data);
  chmodSync(data, 0o300);
  const r = await nightOf(data, 40);
  chmodSync(data, 0o700);
  expect(r).toEqual({ ok: false, why: "failed" });
  expect(readStatus(data).trouble).toMatchObject({ why: "failed" });
  expect(ls("m")).toHaveLength(1);
});

test("one that was let in and hasn't started yet is never replaced by another", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await run(data);
  const to = join(dir, "other");
  const l = looked(await lookBack(to, folder(), words, fast));
  const bring = () => bringBack({ ...fast, dataDir: to, at: l.at, passphrase: words, id: l.backups[0]!.id, machine: "another" });
  expect((await bring()).ok).toBe(true);
  arrive(to);
  writeFileSync(join(incomingOf(to), "mine.txt"), "x");
  expect(await bring()).toEqual({ ok: false, why: "not_empty" });
  const file = join(dir, "one.ducter");
  expect((await writeBundle({ dataDir: data, out: file, passphrase: "made-up-passphrase", from: { computer: "a", os: "linux", partner: "P" }, goes: [], redo: [], stays: [], notes: [], includeBrowser: false })).ok).toBe(true);
  expect(await readBundle({ dataDir: to, file, passphrase: "made-up-passphrase", machine: "another" })).toMatchObject({ ok: false, error: "not_empty" });
  expect([incomingStand(to), existsSync(join(incomingOf(to), "mine.txt"))]).toEqual(["arrived", true]);
});

/** What a change of place writes. */
const files = (at: string) => ["backup.json", "backup.key", "backup-status.json", "backup-said.json", "keys.env"].map((f) => (existsSync(join(at, f)) ? readFileSync(join(at, f), "utf8") : ""));
const NEXT = "backup-next.json";

test("a new place with a key of its own: nothing changes until its passphrase is written down, then the old passphrase and the old key.json open nothing there", async () => {
  const data = home();
  const had = await passphrase(data, folder());
  confirmLock(data);
  await run(data);
  const oldKey = readFileSync(join(root(), "key.json"));
  const said = () => files(data).map((x) => x.replace(/,\s*"undone": \[[^\]]*\]/, ""));
  const [was, on] = [said(), readConfig(data)!.on!];
  mkdirSync(join(dir, "disk2"));
  const to: PlacePick = { folder: join(dir, "disk2") };
  // Not there, refused half way, or its answer lost: all is as it was.
  for (let at = 0; at < 4; at++) {
    let n = 0;
    const over: EngineOpts["over"] = (st) => ({ ...st, get: async (x) => (await st.get(x), n++ === at ? Promise.reject(new StoreError("unreachable")) : st.get(x)), put: async (x, b) => (await st.put(x, b), n++ === at ? Promise.reject(new StoreError("unreachable")) : undefined) });
    expect(await setUpBackup(data, to, { ...fast, over, fresh: true })).toMatchObject({ ok: false });
    expect([said(), existsSync(join(data, NEXT))]).toEqual([was, false]);
  }
  // Made and proven, and nobody has said that it is written down.
  const first = await setUpBackup(data, to, { ...fast, fresh: true });
  if (!first.ok) throw new Error(first.why);
  expect(readdirSync(join(dir, "disk2"))).toEqual(["Ducter Backup"]);
  expect([first.next, said()]).toEqual([true, was]);
  expect(statSync(join(data, NEXT)).mode & 0o777).toBe(0o600);
  const there = (first.place as { at: string }).at;
  say(data, "still to the old place", 2);
  await run(data);
  expect((await listsOf(data))[0]!.b.log.events).toBe(42);
  expect(readdirSync(there).sort()).toEqual(["README.txt", "key-copy.json", "key.json"]);
  expect(await allComeBack(had)).toBe(2);
  // Another one, as the answer got lost. Then it is said.
  const second = await newLock(data, fast);
  if (!second.ok) throw new Error(second.why);
  confirmLock(data);
  expect(readConfig(data)).toMatchObject({ on: { place: { at: there } }, written: true });
  expect([existsSync(join(data, NEXT)), readSaid(data).tell]).toEqual([false, { what: "place", place: "disk2", was: "disk" }]);
  await run(data);
  expect(await opens(second.passphrase, to)).toBe(true);
  for (const x of [had, first.passphrase!]) expect(await opens(x, to)).toBe(false);
  // The old key.json put beside the new backups: the old passphrase opens a key that isn't theirs.
  for (const f of KEYS) writeFileSync(join(there, f), oldKey);
  const thief = await lookBack(join(dir, "thief"), to, had, fast);
  expect(thief.ok && thief.backups.length > 0).toBe(false);
  await run(data).catch(() => {});
  // And the old place still opens, with the passphrase it had.
  expect(await opens(had, { folder: (on.where as { root: string }).root })).toBe(true);
});

test("the change to a new key is cut off anywhere: whoever comes next finishes it, and a night under way says nothing of the old place", async () => {
  const data = home();
  await passphrase(data, folder());
  confirmLock(data);
  await run(data);
  mkdirSync(join(dir, "disk2"));
  const r = await setUpBackup(data, { folder: join(dir, "disk2") }, { ...fast, fresh: true });
  if (!r.ok) throw new Error(r.why);
  const before = join(dir, "before");
  cpSync(data, before, { recursive: true });
  confirmLock(data);
  const done = files(data);
  // Said, and then each number of its files already changed.
  for (let n = 0; n <= done.length; n++) {
    const at = join(dir, `cut${n}`);
    cpSync(before, at, { recursive: true });
    writeFileSync(join(at, NEXT), JSON.stringify({ ...JSON.parse(readFileSync(join(at, NEXT), "utf8")), ready: true }));
    for (const f of ["backup-said.json", "backup.key", "keys.env", "backup-status.json", "backup.json"].slice(0, n)) if (existsSync(join(data, f))) writeFileSync(join(at, f), readFileSync(join(data, f)));
    expect(await runBackup(at, { ...fast, now: () => Date.parse("2026-12-02T03:00:00Z") })).toMatchObject({ ok: n === 0 || expect.any(Boolean) });
    expect([readConfig(at)!.on!.place.at, existsSync(join(at, NEXT)), readFileSync(join(at, "backup.key"), "utf8")]).toEqual([r.place.at, false, done[1]!]);
  }
  // Written down in the middle of a night: that night ends without a word, and never puts the new key in the old place.
  rmSync(data, { recursive: true });
  cpSync(before, data, { recursive: true });
  const old = readFileSync(join(root(), "key.json"));
  let steps = 0;
  const end = await nightOf(data, 3, { step: () => void (++steps === 1 && confirmLock(data)) });
  expect(end).toEqual({ ok: false, quiet: true });
  expect(readStatus(data).last).toBeUndefined();
  expect(readFileSync(join(root(), "key.json"))).toEqual(old);
});

test("a new key at the same place, in a bucket, or where another Ducter is; and one that is thought better of", async () => {
  const data = home();
  const b = fakeS3();
  const pick: PlacePick = { bucket: { address: b.url, bucket: "bk", id: "made-up-id", secret: "made-up-secret", region: "auto" } };
  try {
    const had = await passphrase(data, pick);
    confirmLock(data);
    await run(data);
    const r = await setUpBackup(data, pick, { ...fast, fresh: true });
    if (!r.ok) throw new Error(r.why);
    // Not after all, and then without a new key: the one there is goes on.
    dropNext(data);
    expect(await setUpBackup(data, pick, fast)).toEqual({ ok: true, place: r.place });
    const again = await setUpBackup(data, pick, { ...fast, fresh: true });
    if (!again.ok) throw new Error(again.why);
    confirmLock(data);
    expect(readSaid(data).tell).toEqual({ what: "passphrase" });
    await run(data);
    const l = looked(await lookBack(join(dir, "x"), pick, again.passphrase!, fast));
    expect([l.backups.length, l.more]).toEqual([1, undefined]);
    expect(await opens(had, pick)).toBe(true); // what was there before
    // Another Ducter's: asked first, as always.
    const other = home("other");
    await passphrase(other, folder());
    await run(other);
    expect(await setUpBackup(data, folder(), { ...fast, fresh: true })).toMatchObject({ ok: false, why: "another" });
    expect(await setUpBackup(data, folder(), { ...fast, fresh: true, beside: true })).toMatchObject({ ok: true, next: true });
    stopBackups(data);
    expect(existsSync(join(data, NEXT))).toBe(false);
  } finally {
    b.stop();
  }
});

test("one that is cleared after it was offered isn't called damaged: a night goes on clearing once its backup is safe", async () => {
  const data = home();
  const pick = folder();
  const pass = await passphrase(data, pick);
  await runBackup(data, { ...fast, now: runs });
  const first = readStatus(data).last!.name;
  say(data, "more");
  let there: Looked | undefined;
  let safe = "";
  const again = await runBackup(data, {
    ...fast,
    now: () => runs() + 60_000,
    step: async (what) => {
      if (there || !what.startsWith("del m/")) return;
      safe = readStatus(data).last!.name;
      there = await lookBack(join(dir, "x"), pick, pass, fast);
    },
  });
  expect(again).toMatchObject({ ok: true, name: safe });
  if (!there?.ok) throw new Error("not offered");
  expect(there.backups.map((b) => b.id)).toEqual([safe, first]);
  expect(await bringBack({ ...fast, dataDir: join(dir, "old"), at: there.at, passphrase: pass, id: first })).toEqual({ ok: false, why: "failed" });
  expect(await bringBack({ ...fast, dataDir: join(dir, "new"), at: there.at, passphrase: pass, id: safe })).toMatchObject({ ok: true });
});

test("back to an earlier place: the passphrase it had opens it until the first backup there, then only the one the person has", async () => {
  const data = home();
  mkdirSync(join(dir, "disk2"));
  const second = { folder: join(dir, "disk2") };
  const old = await passphrase(data, folder());
  await runBackup(data, { ...fast, now: runs });
  expect(await setUpBackup(data, second, { ...fast, now: runs })).toMatchObject({ ok: true });
  const now = await newLock(data, fast);
  if (!now.ok) throw new Error(now.why);
  confirmLock(data);
  const opens = async (words: string) => (await lookBack(join(dir, "x"), folder(), words, fast)).ok;
  expect([await opens(old), await opens(now.passphrase)]).toEqual([true, false]);
  expect(await setUpBackup(data, folder(), { ...fast, now: runs })).toEqual({ ok: true, place: expect.any(Object) } as never);
  expect([await opens(old), await opens(now.passphrase)]).toEqual([true, true]);
  night = 1;
  expect((await runBackup(data, { ...fast, now: runs })).ok).toBe(true);
  expect([await opens(old), await opens(now.passphrase)]).toEqual([false, true]);
});

// ---------- a world that isn't as it should be ----------

test("the first folder in a bucket deleted, as the docs advise after a new place: the later one is still found, used and brought back", async () => {
  const data = home();
  await passphrase(data, inBucket());
  await run(data);
  const words = await passphrase(data, inBucket(), { fresh: true });
  confirmLock(data);
  await run(data);
  for (const k of [...bucket!.all.keys()]) if (k.startsWith("ducter-backup/")) bucket!.all.delete(k);
  expect((await back("other", inBucket(), words)).l.at.where).toMatchObject({ bucket: { prefix: "ducter-backup-2/" } });
  // Set up again there it is this one's own, and a stranger's goes in the free one.
  expect(await setUpBackup(data, inBucket(), { ...fast, now: runs })).toMatchObject({ ok: true });
  expect(readConfig(data)!.on!.where).toMatchObject({ bucket: { prefix: "ducter-backup-2/" } });
  const b = home("b");
  await passphrase(b, inBucket(), { beside: true });
  expect(readConfig(b)!.on!.where).toMatchObject({ bucket: { prefix: "ducter-backup/" } });
});

test("a stretch of the Log that went bad: the rest comes back, its numbers are held, and it says from when to when; the days after go on whole", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  say(data, "later", 10);
  await nightOf(data, 1);
  const [{ b: newest }, { b: older }] = (await listsOf(data)) as [{ b: Backup }, { b: Backup }];
  const rot = (piece: string) => writeFileSync(join(root(), piece), Buffer.alloc(statSync(join(root(), piece)).size));
  const [first, second] = newest.log.parts as [Backup["log"]["parts"][0], Backup["log"]["parts"][0]];
  rot(second.piece);
  const was = events(data);
  const { data: other, r } = await back("other", folder(), words);
  expect(r.missing).toEqual([{ entries: second.to - second.from + 1, from: was[second.from - 2]![1] as string, to: was[second.to]![1] as string }]);
  expect(readReceived(other)).toBeUndefined(); // let in
  const now = events(other);
  const hole = (i: number) => i >= second.from - 1 && i < second.to;
  expect(now.map((e, i) => (hole(i) ? e[5] : e))).toEqual(was.map((e, i) => (hole(i) ? "missing" : e)));
  const log = openLog({ path: join(other, "ducter.db"), persona: "p" });
  expect(log.search("later").length).toBeGreaterThan(5);
  log.close();
  // Its own nights are whole from then on, and what is bad there isn't overwritten with the hole.
  const bytes = readFileSync(join(root(), second.piece));
  for (const day of [2, 3]) say(other, "on"), expect((await nightOf(other, day)).ok).toBe(true);
  const days = looked(await lookBack(join(dir, "x"), folder(), words, fast)).backups;
  expect((await bringBack({ ...fast, dataDir: join(dir, "again"), at: looked(await lookBack(join(dir, "x"), folder(), words, fast)).at, passphrase: words, id: days[0]!.id })) as object).not.toHaveProperty("missing");
  expect(readFileSync(join(root(), second.piece))).toEqual(bytes);
  // Even the last stretch: what another night has of it is taken from there.
  const last = older.log.parts.at(-1)!;
  rot(last.piece);
  const l = looked(await lookBack(join(dir, "x"), folder(), words, fast));
  const old = await bringBack({ ...fast, dataDir: join(dir, "old"), at: l.at, passphrase: words, id: l.backups.at(-1)!.id });
  expect(old.ok && old.missing?.map((x) => x.entries)).toEqual([second.to - second.from + 1]);
  // The first, and the small tables: the rest is still a Ducter.
  rot(first.piece);
  rot(newest.tables.pieces[0]!);
  const n = l.backups.findIndex((x) => x.id.includes(newest.writer) && x.entries === 50);
  const early = await bringBack({ ...fast, dataDir: join(dir, "early"), at: l.at, passphrase: words, id: l.backups[n]!.id });
  expect(early).toMatchObject({ ok: true, missing: [{ entries: second.to, to: was[second.to]![1] }], without: { n: 1, some: ["ducter.db"] } });
  expect(early.ok && early.missing![0]).not.toHaveProperty("from");
});

test("a store that answers for names it never got, says yes and keeps nothing, or loses the night's own list: no night counts there, and each ends", async () => {
  const data = home();
  await passphrase(data, inBucket());
  await run(data);
  const last = readStatus(data).last;
  const lies: Record<string, FakeS3["lie"]> = {
    "an empty answer to everything": (m, _k, url) => (m === "GET" && !url.searchParams.has("list-type") ? new Response("") : undefined),
    "an empty answer for lists": (m, k) => (m === "GET" && k.includes("/m/") ? new Response("") : undefined),
    "a page for lists": (m, k) => (m === "GET" && k.includes("/m/") ? new Response("<html>Sign in</html>") : undefined),
    "keeps no list": (m, k) => (m === "PUT" && k.includes("/m/") ? (bucket!.all.delete(k), new Response()) : undefined),
    "keeps no piece": (m, k) => (m === "PUT" && k.includes("/p/") ? (bucket!.all.delete(k), new Response()) : undefined),
  };
  for (const [what, lie] of Object.entries(lies)) {
    bucket!.lie = lie;
    say(data, what, 30);
    let alive = 0;
    const r = await runBackup(data, { ...fast, now: () => runs() + DAY, alive: () => void alive++ });
    expect([what, r.ok, alive < 200]).toEqual([what, false, true]);
    expect([readStatus(data).last, Boolean(readStatus(data).trouble)]).toEqual([last, true]);
  }
  bucket!.lie = undefined;
  await run(data);
  expect(readStatus(data).trouble).toBeUndefined();
});

test("a piece that went bad in a bucket whose lock keeps it: the nights go on, with the same bytes under another name", async () => {
  const data = home();
  const words = await passphrase(data, inBucket());
  await run(data);
  const { b } = (await listsOf(data))[0]!;
  const key = `ducter-backup/${b.log.parts[0]!.piece}`;
  const bytes = bucket!.all.get(key)!;
  bucket!.all.set(key, { ...bytes, bytes: bytes.bytes.subarray(5) } as typeof bytes);
  // Object lock: nothing but the key files is written over or deleted.
  bucket!.refuse = (m, k) => ((m === "PUT" || m === "DELETE") && !k.includes("/key") && bucket!.all.has(k) ? [409, "ObjectLocked"] : undefined);
  for (let i = 0; i < 5; i++) say(data, "on"), expect(await run(data)).toMatchObject({ ok: true });
  delete bucket!.refuse;
  const { data: other, r } = await back("other", inBucket(), words);
  expect(r).not.toHaveProperty("missing");
  expect(events(other)).toEqual(events(data));
});

test("a new place while somebody deleted the folder in use: never that folder again, so nothing changes before the passphrase is written down", async () => {
  const data = home();
  await passphrase(data, folder());
  await run(data);
  rmSync(root(), { recursive: true });
  await passphrase(data, folder(), { fresh: true });
  expect(existsSync(root())).toBe(false);
  confirmLock(data);
  expect((readConfig(data)!.on!.where as { root: string }).root.endsWith("/Ducter Backup 2")).toBe(true);
  expect(await run(data)).toMatchObject({ ok: true });
});

test("the same thing asked over and over is no sign of life", async () => {
  mkdirSync(join(dir, "disk", "Ducter Backup"));
  let alive = 0;
  const s = openWhere({ root: root() }, undefined, { alive: () => void alive++ });
  for (let i = 0; i < 100; i++) await s.get("m/x"), await s.list("m/");
  expect(alive).toBeLessThan(30);
  await s.get("m/another");
  expect(alive).toBeGreaterThan(0);
});

test("older backups that vanish are looked for on three days, then said to be gone", async () => {
  const data = home();
  await passphrase(data, folder());
  for (const day of [0, 1, 2, 3]) await nightOf(data, day);
  for (const f of ls("m").slice(0, 2)) rmSync(join(root(), "m", f));
  await nightOf(data, 4);
  const days = [0, 1].map((d) => new Date(NIGHT0 + d * DAY).toISOString());
  expect(flawsOf(readStatus(data), NIGHT0 + 4 * DAY)).toEqual({ again: { backups: days } });
  await nightOf(data, 5);
  for (const day of [6, 7, 20]) {
    await nightOf(data, day);
    expect(flawsOf(readStatus(data), NIGHT0 + day * DAY)).toEqual({ gone: days });
  }
  await nightOf(data, 40);
  expect(flawsOf(readStatus(data), NIGHT0 + 40 * DAY)).toBeUndefined();
});

test("another that holds the folder is let be for a night, not for days", async () => {
  const data = home();
  await passphrase(data, folder());
  await nightOf(data, 0);
  const free = sendLock(data, "backup.lock")!;
  expect(await nightOf(data, 1)).toEqual({ ok: false, quiet: true });
  expect(await nightOf(data, 2)).toEqual({ ok: false, why: "failed" });
  expect(readStatus(data).trouble).toMatchObject({ why: "failed" });
  free();
  expect((await nightOf(data, 3)).ok).toBe(true);
});

test("a folder of backups under any name, chosen itself or in the one around it", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  writeFileSync(join(dir, "disk", "key.json"), '{"a":1}'); // somebody else's file of that name makes no place
  for (const name of ["Ducter Backup (1)", "old laptop"]) {
    renameSync(root(), join(dir, "disk", name));
    for (const pick of [join(dir, "disk", name), join(dir, "disk")]) expect(looked(await lookBack(join(dir, "x"), { folder: pick }, words, fast)).at.where).toEqual({ root: realpathSync(join(dir, "disk", name)) });
    for (const f of KEYS) renameSync(join(dir, "disk", name, f), join(dir, f));
    expect(await lookBack(join(dir, "x"), { folder: join(dir, "disk", name) }, words, fast)).toEqual({ ok: false, why: "damaged" }); // there, by its lists
    for (const f of KEYS) renameSync(join(dir, f), join(dir, "disk", name, f));
    renameSync(join(dir, "disk", name), root());
  }
  expect(readdirSync(join(dir, "disk")).sort()).toEqual(["Ducter Backup", "key.json"]);
});

test("the passphrase that brought it back goes on opening it, whichever of the two key files it was in; one from before a newer one doesn't come to life again", async () => {
  const data = home();
  const first = await passphrase(data, folder());
  await nightOf(data, 0);
  const was = readFileSync(join(root(), "key-copy.json"));
  const made = await newLock(data, fast);
  confirmLock(data);
  await nightOf(data, 1);
  const now = readFileSync(join(root(), "key.json"));
  writeFileSync(join(root(), "key-copy.json"), was); // as a drive that brought an older one back
  const { data: other } = await back("other", folder(), first);
  expect((await nightOf(other, 32)).ok).toBe(true);
  for (const w of [first, made.ok ? made.passphrase : ""]) looked(await lookBack(join(dir, "x"), folder(), w, fast));
  rmSync(join(dir, "disk"), { recursive: true });
  mkdirSync(join(dir, "disk"));
  const b = home("b");
  const one = await passphrase(b, folder());
  await nightOf(b, 0);
  const copy = readFileSync(join(root(), "key-copy.json"));
  const two = await newLock(b, fast);
  confirmLock(b);
  await nightOf(b, 1);
  writeFileSync(join(root(), "key-copy.json"), copy);
  const { data: c } = await back("c", folder(), two.ok ? two.passphrase : "");
  await nightOf(c, 32);
  expect(await lookBack(join(dir, "x"), folder(), one, fast)).toEqual({ ok: false, why: "passphrase" });
  expect(now).not.toEqual(was);
});

test("one bundle on two computers: only one of them goes on in the place, and the other says why", async () => {
  const data = home();
  await passphrase(data, folder());
  await nightOf(data, 0);
  const file = join(dir, "one.ducter");
  expect((await writeBundle({ dataDir: data, out: file, passphrase: "made-up-passphrase", from: { computer: "a", os: "linux", partner: "P" }, goes: [], redo: [], stays: [], notes: [], includeBrowser: false })).ok).toBe(true);
  await nightOf(data, 0.5); // the old one, once more before it was put away
  const two = [];
  for (const name of ["one", "two"]) {
    const to = join(dir, name);
    expect(await readBundle({ dataDir: to, file, passphrase: "made-up-passphrase", machine: "another" })).toMatchObject({ ok: true });
    arrive(to, NIGHT0 + 0.6 * DAY);
    settleMove(to);
    say(to, name);
    two.push(to);
  }
  expect(new Set([data, ...two].map((x) => readConfig(x)!.writer)).size).toBe(3);
  expect((await nightOf(two[0]!, 1)).ok).toBe(true);
  expect(await nightOf(two[1]!, 1.1)).toEqual({ ok: false, why: "another" });
  expect((await nightOf(two[0]!, 2)).ok).toBe(true);
});

test("the folder of a home simply copied to another computer: both have one name, and from the next night on only one goes on", async () => {
  const data = home();
  await passphrase(data, folder());
  for (const day of [0, 1, 2]) say(data, `day ${day}`), await nightOf(data, day);
  const copy = join(dir, "copied");
  cpSync(data, copy, { recursive: true });
  const went: string[] = [];
  for (let day = 3; day < 7; day++)
    for (const at of [data, copy]) {
      say(at, `${basename(at)} ${day}`);
      const r = await nightOf(at, day + (at === copy ? 0.1 : 0));
      went.push(r.ok ? basename(at) : (r as { why: string }).why);
    }
  expect(went).toEqual(["home", "copied", "another", "copied", "another", "copied", "another", "copied"]);
  expect(ls("m").length).toBeGreaterThan(7); // and none of the days of the one that stopped went for the other's
});

test("a clock that was a year ahead when it began doesn't let two go on in one place", async () => {
  const data = home();
  const words = await passphrase(data, folder(), { now: () => NIGHT0 + 365 * DAY });
  await nightOf(data, 0);
  const { data: other } = await back("other", folder(), words);
  say(other, "on");
  expect((await nightOf(other, 32)).ok).toBe(true);
  say(data, "awake again");
  expect(await nightOf(data, 33)).toEqual({ ok: false, why: "another" });
  expect((await nightOf(other, 34)).ok).toBe(true);
});

test("most files gone in one night is written down to be said; the backup from before has them", async () => {
  const data = home();
  await passphrase(data, folder());
  for (let i = 0; i < 20; i++) writeFileSync(join(data, "media", `${i}.jpg`), `${i}`);
  await nightOf(data, 0);
  expect(readStatus(data).flaws).toBeUndefined();
  rmSync(join(data, "media"), { recursive: true });
  await nightOf(data, 1);
  expect(readStatus(data).flaws?.away).toMatchObject({ n: 22, at: new Date(NIGHT0 + DAY).toISOString() });
  expect(flawsOf(readStatus(data), NIGHT0 + DAY)).toBeUndefined(); // the partner's to say, once
});

test("another bucket with its own key, cut off at any write: the settings and the key are of the same one", async () => {
  const data = home();
  await passphrase(data, inBucket());
  await run(data);
  confirmLock(data);
  const other = fakeS3({ bucket: "two", id: "made-up-other", secret: "made-up-other-secret" });
  try {
    const r = await setUpBackup(data, { bucket: { address: other.url, bucket: "two", id: "made-up-other", secret: "made-up-other-secret", region: "auto" } }, { ...fast, now: runs });
    expect(r.ok).toBe(true);
    // As it is when a kill came right after the one file that decides.
    const after = Object.fromEntries(["backup.json", "keys.env", "backup-status.json"].map((f) => [f, readFileSync(join(data, f), "utf8")]));
    expect(readKeys(data).DUCTER_BACKUP_KEY_ID).toBe("made-up-other");
    const c = readConfig(data)!;
    const where = c.on!.where;
    const back1 = await setUpBackup(data, inBucket(), { ...fast, now: runs });
    expect(back1.ok).toBe(true);
    writeFileSync(join(data, NEXT), JSON.stringify({ place: c.on!.place, where, began: { n: 0, at: 0 }, master: readMaster(data)!.toString("base64"), lock: c.lock, key: { id: "made-up-other", secret: "made-up-other-secret" }, ready: true, as: { config: c, status: JSON.parse(after["backup-status.json"]!), stays: false } }));
    expect((await run(data)).ok).toBe(true);
    expect([readKeys(data).DUCTER_BACKUP_KEY_ID, readConfig(data)!.on!.where, existsSync(join(data, NEXT))]).toEqual(["made-up-other", where, false]);
  } finally {
    other.stop();
  }
});

test("a name that would be a path on Windows is left out there, and the rest arrives", async () => {
  const data = home();
  const words = await passphrase(data, folder());
  await nightOf(data, 0);
  const l = looked(await lookBack(join(dir, "x"), folder(), words, fast));
  const r = await bringBack({ ...fast, dataDir: join(dir, "x"), at: l.at, passphrase: words, id: l.backups[0]!.id, platform: "win32" });
  expect(r).toMatchObject({ ok: true, without: { n: 1, some: ["media/odd \\ name.txt"] } });
});

test("a name that isn't text is said, never passed over", () => {
  expect([isGarbled("caf\uFFFD.jpg"), isGarbled("café.jpg")]).toEqual([true, false]);
  if (process.platform !== "linux") return; // no other system has such names
  const data = home();
  writeFileSync(Buffer.concat([Buffer.from(join(data, "media") + "/caf"), Buffer.from([0xe9]), Buffer.from(".jpg")]), "x");
  const unread: string[] = [];
  for (const _ of carried(data, { includeBrowser: false, platform: "linux", env: { DUCTER_SAVED_KEY: "file" }, unread: (p) => void unread.push(p) }));
  expect(unread).toEqual(["media/caf\uFFFD.jpg"]);
});
