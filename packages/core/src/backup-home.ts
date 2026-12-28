// D1212 (design/backup.md): this Ducter's backups: where they go, one night's work, and the passphrase. Everything here
// runs in a process of its own (backup-job.ts), never in the one that serves: a disk that hangs, or a gigabyte to read,
// is nobody's wait. Killed at any moment, the next one goes on.
//
//   backup.json         where, and whose they are. Moves along
//   backup.key          the backups' own key, 0600: a night never asks for the passphrase. Moves along
//   backup-next.json    a new place with a key of its own (0600), until the person has written its passphrase down
//   backup-status.json  the last one, and what is in the way since
//   backup-said.json    what the partner has said of it, or has yet to. Moves along
//   backup-work/        lists seen before, what was read back when, the small tables on their way: this computer's own,
//                       and only shortcuts: it can go at any moment
import { constants, Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, type Stats, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import type { BackupPlace, BackupWhy, Flaws, PlacePick, Some } from "@ducter/protocol/src/backup.ts";
import { dropKey, readKeys, writeKey } from "@ducter/protocol/src/keys.ts";
import { DUCTER_VERSION } from "@ducter/protocol/src/version.ts";
import { describe, findPlaces, insides, isOurs, OUR_FOLDER, type Found, type PlacesInput } from "./backup-places.ts";
import { type About, anotherAt, askAbsent, type Backup, type BackupKey, BAD_DAYS, type Began, type BackupSource, check, clear, DamagedError, type Entry, forgetRows, GoneError, idOf, isKeyFile, isKeyOf, isPast, joinLocks, KEY_COPY, KEY_FILE, keyFrom, lineOf, type ListCache, type Lock, lockMaster, type LogRow, madeHere, newMaster, openMaster, NewerError, newSeen, numberOf, ours, packKeys, type PieceStore, readBackup, readKeyFile, readPiece, type Seen, Shelf, type SourceFile, UnreadError, type Work, writeBackup, writerOf } from "./backup-pieces.ts";
import { anewWriter, newWriter, placeId } from "./backup-writer.ts";
import { type Bucket, bucketAt, type BucketKey, type BucketOpts, bucketStore, findBucket, folderStore, StoreError, sweepFolder } from "./backup-store.ts";
import { SCHEMA_VERSION } from "./log.ts";
import { machineId } from "./machine.ts";
import { type BundleItem, carried, newPassphrase, snapshotDb, someOf } from "./move-bundle.ts";
import { moveStand, sendLock, syncDir, writeDurable } from "./move-state.ts";
import { thisComputer } from "./this-computer.ts";

export const BACKUP_FILE = "backup.json";
export const BACKUP_KEY = "backup.key";
export const BACKUP_NEXT = "backup-next.json";
export const BACKUP_STATUS = "backup-status.json";
export const BACKUP_SAID = "backup-said.json";
export const BACKUP_WORK = "backup-work";
export const BACKUP_LOCK = "backup.lock";
/** In keys.env. `DUCTER_`: no agent is ever given one (child-env.ts). */
export const BUCKET_ID = "DUCTER_BACKUP_KEY_ID";
export const BUCKET_SECRET = "DUCTER_BACKUP_SECRET";

/** Where our own folder is, in that place. */
export type Where = { root: string } | { bucket: Bucket };
export interface BackupConfig {
  v: 1;
  /** Absent: turned off. */
  on?: { place: BackupPlace; where: Where };
  /** Turned off: where they were. */
  left?: { place: BackupPlace; where: Where; last?: string };
  /** Which running Ducter writes: made anew when one starts from a backup. */
  writer: string;
  /** By place, when this Ducter began there: those of others up to it aren't somebody at work now. */
  began?: Record<string, Began>;
  /** key.json as it has to be there (readKeyFile): the passphrase, and the one before until the new one is written down. */
  lock: string;
  /** The person has written the passphrase down. */
  written: boolean;
  /** Until then: which of the locks is the new one's, by its salt. */
  fresh?: string;
  /** Until then: that passphrase was handed to somebody. One that a kill kept from everybody can't have been written down. */
  handed?: true;
  /** Keys made for a new place, by their id, that this Ducter never took: what they lie in is nobody's. */
  undone?: string[];
  /** Until then: the person has one from before, and it goes on opening everything. */
  before?: true;
}
export interface BackupStatus {
  last?: { at: string; sent: number; name: string };
  /** `days`: each with a try that failed. `tries`: how many in a row. */
  trouble?: { why: BackupWhy; since: string; days: string[]; tries: number };
  tried?: string;
  /** The backup whose Log is this one's: the last made here, or the one this Ducter came back from. */
  same?: string;
  /** Up to where what was forgotten here has left the backups too (log.ts forgetIn), and that row's own number: another there means this Log isn't as far any more. */
  forgot?: { n: number; seq: number };
  /** The same, gone through once: what a late listing hid then is found by the next night, which goes through it again. */
  forgotOnce?: { n: number; seq: number };
  /** What the last one had to leave out or found. `lost` and `gone` are of the place, `kept` since when something forgotten is still there. */
  flaws?: Pick<Flaws, "skipped" | "lost"> & { since?: string; gone?: { at: string; found: string }[]; /** Backups that can't come back as the place is now. */ out?: string[]; kept?: string; again?: Flaws["again"]; /** Most of what was backed up isn't on this computer any more, since that night. */ away?: Some & { at: string } };
}
/** What there is to say, and what was said: each by the moment it began, so once. */
export interface BackupSaid {
  trouble?: string;
  skipped?: string;
  kept?: string;
  away?: string;
  /** The passphrase nobody has said is written down, since when, and whether that was said. */
  waits?: { id: string; since: string; said?: true };
  /** To be said yet: somebody made a new passphrase, or chose another place. */
  tell?: { what: "passphrase" } | { what: "place"; place: string; was: string };
}

const read = <T>(dataDir: string, name: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(join(dataDir, name), "utf8")) as T;
  } catch {
    return undefined;
  }
};
export const readConfig = (dataDir: string) => read<BackupConfig>(dataDir, BACKUP_FILE);
export const readStatus = (dataDir: string): BackupStatus => read<BackupStatus>(dataDir, BACKUP_STATUS) ?? {};
export const writeConfig = (dataDir: string, c: BackupConfig) => writeDurable(join(dataDir, BACKUP_FILE), c);
export const readSaid = (dataDir: string): BackupSaid => read<BackupSaid>(dataDir, BACKUP_SAID) ?? {};
export const writeSaid = (dataDir: string, s: BackupSaid) => writeDurable(join(dataDir, BACKUP_SAID), s);
export const writeStatus = (dataDir: string, s: BackupStatus) => writeDurable(join(dataDir, BACKUP_STATUS), s);
export function readMaster(dataDir: string): Buffer | undefined {
  try {
    const b = Buffer.from(readFileSync(join(dataDir, BACKUP_KEY), "utf8").trim(), "base64");
    return b.length === 32 ? b : undefined;
  } catch {
    return undefined;
  }
}
export function writeMaster(dataDir: string, master: Buffer): void {
  const path = join(dataDir, BACKUP_KEY);
  writeFileSync(`${path}.tmp`, `${master.toString("base64")}\n`, { mode: 0o600 });
  // On the disk before anything there is locked with it: a power cut must not leave backups nobody can go on with.
  const fd = openSync(`${path}.tmp`, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(`${path}.tmp`, path);
  syncDir(dataDir);
}
export function writeBucketKey(dataDir: string, key: BucketKey | undefined): void {
  if (key) writeKey(dataDir, BUCKET_ID, key.id), writeKey(dataDir, BUCKET_SECRET, key.secret);
  else dropKey(dataDir, BUCKET_ID), dropKey(dataDir, BUCKET_SECRET);
}

/**
 * A new place with a key of its own: proven, and not in use. Nothing here changes for it until the person says that its
 * passphrase is written down, so at every moment the one they have opens the backups that go on.
 */
export interface NextPlace {
  place: BackupPlace;
  where: Where;
  began: Began;
  master: string;
  lock: string;
  key?: BucketKey;
  /** This Ducter made it, empty. */
  made?: true;
  handed?: true;
  /** Written down: it is the one from here on, whatever cuts the change off. */
  ready?: true;
  /** A bucket with the key this Ducter has already: its settings and its access key change together, or not at all. */
  as?: { config: BackupConfig; status: BackupStatus; stays: boolean };
}
export function readNext(dataDir: string): NextPlace | undefined {
  const n = read<NextPlace>(dataDir, BACKUP_NEXT);
  if (n?.ready) takeNext(dataDir);
  return n?.ready ? undefined : n;
}
export const dropNext = (dataDir: string) => rmSync(join(dataDir, BACKUP_NEXT), { force: true });
/** Each step can be done twice, and the file that says to goes last. False: a night has the key file in hand; whoever comes next does it. */
function takeNext(dataDir: string): boolean {
  const unlock = sendLock(dataDir, "backup-key.lock");
  if (!unlock) return false;
  try {
    const n = read<NextPlace>(dataDir, BACKUP_NEXT);
    if (!n?.ready) return true;
    const was = readConfig(dataDir);
    if (was?.on && placeId(was.on.where) !== placeId(n.where)) writeSaid(dataDir, { ...readSaid(dataDir), tell: !n.as && was.on.place.name === n.place.name ? { what: "passphrase" } : { what: "place", place: n.place.name, was: was.on.place.name } });
    writeMaster(dataDir, Buffer.from(n.master, "base64"));
    writeBucketKey(dataDir, n.key);
    if (n.as) {
      if (!n.as.stays) forgetPlaces(dataDir);
      if (n.made) rememberPlace(dataDir, n.where, madeHere());
      writeStatus(dataDir, n.as.status);
      writeConfig(dataDir, n.as.config);
      dropNext(dataDir);
      return true;
    }
    forgetPlaces(dataDir);
    writeStatus(dataDir, existsSync(join(dataDir, "ducter.db")) ? { forgot: forgotten(dataDir, undefined).mark } : {});
    if (n.made) rememberPlace(dataDir, n.where, madeHere());
    writeConfig(dataDir, { v: 1, on: { place: n.place, where: n.where }, writer: was?.writer ?? newWriter(), began: { ...was?.began, [placeId(n.where)]: n.began }, lock: n.lock, written: true });
    dropNext(dataDir);
    return true;
  } finally {
    unlock();
  }
}

export interface EngineOpts {
  store?: BucketOpts;
  places?: Omit<PlacesInput, "dataDir">;
  now?: () => number;
  /** How much of the time it works; the rest it sleeps. */
  share?: number;
  pieceBytes?: number;
  /** What to sign in to again after bringing it back, as a move lists it. */
  redo?: () => Promise<BundleItem[]>;
  /** Said before each thing asked of the place, each try and each list too: it gets on. */
  alive?: () => void;
  /** Test seams: before each thing asked of the place (not a list), and the place itself. */
  step?: (what: string) => Promise<void> | void;
  over?: (store: PieceStore, where: Where) => PieceStore;
}

/** What went wrong, in the word the screens have. */
export function whyOf(e: unknown): BackupWhy {
  if (e instanceof PlaceError) return e.why;
  if (e instanceof NewerError) return "newer";
  if (e instanceof StoreError) return e.why === "locked" ? "key_refused" : e.why;
  return noRoom(e) ? "no_space" : "failed";
}
export class PlaceError extends Error {
  constructor(
    readonly why: BackupWhy,
    readonly last?: string,
  ) {
    super(why);
  }
}

/** So often one thing is asked of a place in one job, at most, by one that gets on. */
const SAME = 10;
export function openWhere(w: Where, key: BucketKey | undefined, o: EngineOpts = {}): PieceStore {
  // The same thing asked again and again is no sign of life, whatever answers.
  const asked = new Map<string, number>();
  let news = true;
  const alive = () => void (news && o.alive?.());
  const opts = { ...o.store, alive };
  const bare = "root" in w ? folderStore(w.root) : key ? bucketStore(w.bucket, key, opts) : undefined;
  if (!bare) throw new StoreError("key_refused", "no key here");
  const store = o.over?.(bare, w) ?? bare;
  const ask = (what: string) => {
    asked.set(what, (asked.get(what) ?? 0) + 1);
    news = asked.get(what)! <= SAME;
    alive();
  };
  const before = async (what: string) => (ask(what), await o.step?.(what));
  return {
    get: async (n) => (await before(`get ${n}`), store.get(n)),
    put: async (n, b) => (await before(`put ${n}`), store.put(n, b)),
    del: async (n) => (await before(`del ${n}`), store.del(n)),
    list: async (p) => (ask(`list ${p}`), store.list(p)),
  };
}
/** For whoever finds the folder while they tidy up. */
export const NOTE_FILE = "README.txt";
const NOTE = `These are Ducter's backups. Please keep this whole folder.

Everything in it is locked, so the names say nothing and no other program can open it.
To bring Ducter back from it: start Ducter on a new computer, choose "From a backup", choose this place,
and type the passphrase you wrote down.
If you no longer need these backups, turn them off in Ducter first, then delete the folder.
https://ducter.ai/docs/backup

这里是 Ducter 的备份，请整个留着。

里面的东西都锁着，所以名字看不出是什么，别的程序也打不开。
要用它找回 Ducter：在新电脑上启动 Ducter，选“从备份”，选这个地方，输入你抄下的口令。
不再需要的话，先在 Ducter 里停止备份，再删掉这个文件夹。
https://ducter.ai/docs/backup
`;
/** Nothing depends on it, so nothing stops for it. */
const leaveNote = (store: PieceStore) => store.put(NOTE_FILE, Buffer.from(NOTE)).catch(() => {});

const bucketKey = (dataDir: string): BucketKey | undefined => {
  const k = readKeys(dataDir);
  return k[BUCKET_ID] && k[BUCKET_SECRET] ? { id: k[BUCKET_ID], secret: k[BUCKET_SECRET] } : undefined;
};

/** The lists, kept here once they opened: a drive that took their content out of this computer isn't asked for it every
 *  night. Its name holds the time and size the place says of it; another time or size and it is asked again. */
function listCache(dir: string): ListCache {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const of = (name: string) => readdirSync(dir).filter((f) => f.startsWith(`${basename(name)}.`) && !f.endsWith(".tmp"));
  const at = (e: Entry) => join(dir, `${basename(e.name)}.${e.size}.${Math.round(e.at)}`);
  const get = (path: string) => (existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined);
  return {
    get: (e) => (e.size === undefined ? undefined : get(at(e))),
    keep(e, bytes) {
      if (e.size === undefined || existsSync(at(e))) return;
      for (const f of of(e.name)) rmSync(join(dir, f), { force: true });
      writeFileSync(`${at(e)}.tmp`, bytes, { mode: 0o600 });
      renameSync(`${at(e)}.tmp`, at(e));
    },
    last: (name) => ((f) => (f ? get(join(dir, f)) : undefined))(of(name)[0]),
    names: () => [...new Set(readdirSync(dir).map((f) => `m/${f.split(".")[0]}`))],
    drop: (name) => of(name).forEach((f) => rmSync(join(dir, f), { force: true })),
  };
}
export { newWriter, placeId };
/** What this computer remembers of a place, each a shortcut that can go at any time. */
const forgetPlaces = (dataDir: string) => {
  const work = join(dataDir, BACKUP_WORK);
  if (existsSync(work)) for (const f of readdirSync(work)) if (/^(lists|read)-/.test(f)) rmSync(join(work, f), { recursive: true, force: true });
};

/** key.json and its copy as they are there. `lock`: the one that is whole, or whatever is there in its name. */
interface KeysThere {
  files: (Uint8Array | undefined)[];
  lock?: Uint8Array;
}
const KEY_FILES = [KEY_FILE, KEY_COPY];
export async function keysThere(store: PieceStore): Promise<KeysThere> {
  const files = [];
  for (const f of KEY_FILES) files.push(await store.get(f));
  // Before anybody is told that this is somebody else's, or it is put right: does the place know what it has?
  if (files.some((f) => f && !isKeyFile(f))) await askAbsent(store, `key-${randomBytes(6).toString("hex")}.json`);
  const lock = files.find((f) => f && isKeyFile(f)) ?? files.find((f) => f);
  return { files, ...(lock ? { lock } : {}) };
}
const same = (a: Uint8Array | undefined, b: Uint8Array) => Boolean(a && Buffer.from(b).equals(a));
/** Written, and read back: a passphrase is only shown for a place that really has it. */
const putKeys = async (store: PieceStore, there: KeysThere | undefined, lock: Buffer) => {
  for (const [i, f] of KEY_FILES.entries())
    if (!same(there?.files[i], lock)) {
      await store.put(f, lock);
      if (!same(await store.get(f), lock)) throw new StoreError("failed", "it gave back something else");
    }
};
export const locksIn = (master: Buffer, k: KeysThere) => k.files.flatMap((f) => (f && isKeyOf(master, f) ? readKeyFile(f)!.locks : []));
const mineIn = (c: BackupConfig | undefined): Lock[] => readKeyFile(c && Buffer.from(c.lock, "base64"))?.locks ?? [];
/** The ways in that the person has: not a passphrase that was made and never said to be written down. */
const sureIn = (c: BackupConfig | undefined): Lock[] => (c && !c.written ? (c.before ? mineIn(c).filter((l) => l.salt !== c.fresh) : []) : mineIn(c));
const lockFile = (master: Buffer, locks: Lock[]) => packKeys({ id: idOf(master), locks });

const isAt = (c: BackupConfig | undefined, w: Where) => Boolean(c?.on && placeId(c.on.where) === placeId(w));
/** Whoever writes key.json has this: a night must not put back what a new passphrase just replaced. */
async function overKeys<T>(dataDir: string, f: () => Promise<T>): Promise<T> {
  let unlock: (() => void) | undefined;
  for (const until = performance.now() + 30_000; !(unlock = sendLock(dataDir, "backup-key.lock")); await Bun.sleep(50)) if (performance.now() > until) throw new StoreError("unreachable", "key.json is being written");
  try {
    return await f();
  } finally {
    unlock();
  }
}
/** key.json and its copy as they have to be, by what is so now and not when the night began: the passphrase the person has opens it at any moment. */
async function settleKeys(dataDir: string, where: Where, store: PieceStore, there: KeysThere): Promise<void> {
  await overKeys(dataDir, async () => {
    const c = readConfig(dataDir);
    const master = readMaster(dataDir);
    if (!c || !master || !isAt(c, where)) return; // another place has another key
    const locks = joinLocks(mineIn(c), locksIn(master, there));
    const lock = lockFile(master, locks);
    if (lock.toString("base64") !== c.lock) writeConfig(dataDir, { ...c, lock: lock.toString("base64") });
    const lost = !there.lock || !isKeyFile(there.lock);
    await putKeys(store, there, lock);
    if (lost) await leaveNote(store);
  });
}
export async function settlePlace(dataDir: string, o: EngineOpts = {}): Promise<void> {
  const on = readConfig(dataDir)?.on;
  if (!on) return;
  const store = openWhere(on.where, bucketKey(dataDir), o);
  await settleKeys(dataDir, on.where, store, await keysThere(store));
}
/** "I've written it down": from here on it is the one, and the one before is on its way out (settleKeys). True: there is one to take out. */
export function confirmLock(dataDir: string): boolean {
  const next = readNext(dataDir);
  if (next) {
    writeDurable(join(dataDir, BACKUP_NEXT), { ...next, ready: true } satisfies NextPlace);
    takeNext(dataDir);
    return false; // what is in the old place stays as it is
  }
  const c = readConfig(dataDir);
  if (!c || c.written) return false;
  const { fresh, before, handed: _, ...rest } = c;
  const master = readMaster(dataDir);
  const mine = mineIn(c).filter((l) => l.salt === fresh);
  writeConfig(dataDir, { ...rest, ...(master && mine.length ? { lock: lockFile(master, mine).toString("base64") } : {}), written: true });
  // Before the first backup it is only the page that was closed too early.
  if (before && readStatus(dataDir).last) writeSaid(dataDir, { ...readSaid(dataDir), tell: { what: "passphrase" } });
  return Boolean(before);
}
/** The passphrase that waits is on somebody's screen now. */
export function handOver(dataDir: string): void {
  const next = readNext(dataDir);
  const c = readConfig(dataDir);
  if (next) writeDurable(join(dataDir, BACKUP_NEXT), { ...next, handed: true } satisfies NextPlace);
  else if (c && !c.written) writeConfig(dataDir, { ...c, handed: true });
}
/** Can somebody have written down the one that waits? */
export const wasHanded = (dataDir: string): boolean => Boolean((readNext(dataDir) ?? readConfig(dataDir))?.handed);
/** A new passphrase nobody was shown: the one before is the one, as if nothing had been asked. */
export function dropNewLock(dataDir: string): void {
  if (readNext(dataDir)) return; // nothing goes there yet, whatever its passphrase is
  const c = readConfig(dataDir);
  const master = readMaster(dataDir);
  if (!c || !master || c.written || !c.before) return;
  const lock = lockFile(master, sureIn(c)).toString("base64");
  const { fresh: _, before: __, handed: ___, ...rest } = c;
  writeConfig(dataDir, { ...rest, lock, written: true });
}

const readFileOf = (dataDir: string, w: Where) => join(dataDir, BACKUP_WORK, `read-${placeId(w)}.json`);
export function rememberPlace(dataDir: string, w: Where, seen: Seen): void {
  mkdirSync(join(dataDir, BACKUP_WORK), { recursive: true, mode: 0o700 });
  writeDurable(readFileOf(dataDir, w), seen);
}

/** Whose key.json that is. A file that isn't one any more says nothing: then what lies beside it does. */
async function whose(master: Buffer, lock: Uint8Array | undefined, store: PieceStore, shelf?: Shelf): Promise<"ours" | "theirs" | "nobody"> {
  if (lock && isKeyFile(lock)) return isKeyOf(master, lock) ? "ours" : "theirs";
  const s = shelf ?? (await new Shelf(store, keyFrom(master)).open());
  if (s.lists.length) return "ours";
  if (!s.damaged.length && !s.pieces.size) return "nobody";
  for (const name of [...s.pieces.keys()].slice(0, 3))
    try {
      await readPiece(store, keyFrom(master), name);
      return "ours";
    } catch (e) {
      if (!(e instanceof DamagedError)) throw e;
    }
  return "theirs";
}

// ---------- what goes ----------

/** The events, and what is made from them again: everything else in the Log's file goes in the small copy, whatever its name. */
const derived = (table: string) => table === "events" || /^events_(fts|bg)/.test(table) || table.startsWith("sqlite_");
const quoted = (n: string) => `"${n.replaceAll('"', '""')}"`;
const uri = (path: string, how: string) => `file:${encodeURI(resolve(path)).replace(/[?#]/g, encodeURIComponent)}?${how}`;

/** The Log's small tables and its last number, of one moment. */
export function copyTables(log: string, dest: string): number {
  for (const f of [dest, `${dest}-journal`, `${dest}-wal`]) rmSync(f, { force: true });
  const db = new Database(dest, constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_CREATE | constants.SQLITE_OPEN_URI);
  try {
    db.exec("PRAGMA synchronous = OFF; PRAGMA busy_timeout = 5000");
    db.query("ATTACH ? AS h").run(uri(log, "mode=ro"));
    return db.transaction(() => {
      const head = (db.query("SELECT COALESCE(MAX(seq), 0) AS n FROM h.events").get() as { n: number }).n;
      for (const t of db.query("SELECT name, sql FROM h.sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string; sql: string }[]) {
        if (derived(t.name)) continue;
        db.exec(t.sql);
        db.exec(`INSERT INTO main.${quoted(t.name)} SELECT * FROM h.${quoted(t.name)}`);
      }
      return head;
    })();
  } finally {
    db.close();
  }
}

/** This computer's own disk is full. */
const noRoom = (e: unknown) => ["ENOSPC", "EDQUOT", "SQLITE_FULL"].includes((e as { code?: string }).code ?? "") || /database or disk is full/i.test((e as Error).message ?? "");
/** Something of this computer's: gone, unreadable, or its disk is full. */
const here = <T>(path: string, f: () => T): T => {
  try {
    return f();
  } catch (e) {
    if (e instanceof GoneError || noRoom(e)) throw e;
    const code = (e as { code?: string }).code ?? "";
    throw code === "ENOENT" ? new GoneError(path) : new UnreadError(`${path}: ${code || (e as Error).message}`);
  }
};
const bytesOf = (fd: number, offset: number, length: number): Uint8Array => {
  const b = Buffer.alloc(Math.min(length, Math.max(0, fstatSync(fd).size - offset)));
  return b.subarray(0, readSync(fd, b, 0, b.length, offset));
};
const part = (path: string, offset: number, length: number): Uint8Array =>
  here(path, () => {
    const fd = openSync(path, "r");
    try {
      return bytesOf(fd, offset, length);
    } finally {
      closeSync(fd);
    }
  });
/** Size and time are what whoever writes a file can set; the other two are the system's own. */
const stampOf = (st: Stats) => `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
/** Read through one open file from its beginning to its end, so another put in its place meanwhile isn't mixed in. */
const fileAt = (path: string, abs: string): SourceFile => {
  const st = statSync(abs);
  let open: { fd: number; stamp: string } | undefined;
  const close = () => {
    if (open) closeSync(open.fd);
    open = undefined;
  };
  return {
    path,
    size: st.size,
    stamp: stampOf(st),
    read: async (o, l) =>
      here(abs, () => {
        if (!open) {
          const fd = openSync(abs, "r");
          open = { fd, stamp: stampOf(fstatSync(fd)) };
        }
        return bytesOf(open.fd, o, l);
      }),
    same() {
      if (!open) return true;
      try {
        // Another one there by now is the next night's; this one is whole.
        return stampOf(fstatSync(open.fd)).split(":").slice(0, 2).join() === open.stamp.split(":").slice(0, 2).join();
      } catch {
        return false;
      } finally {
        close();
      }
    },
  };
};

/** A backup says nothing of itself: where it arrives, these are written anew (backup-back.ts). */
const OWN = new Set([BACKUP_NEXT, BACKUP_FILE, BACKUP_KEY, BACKUP_STATUS, BACKUP_SAID]);

function lineAt(db: Database, seq: number): string | undefined {
  const r = db.query("SELECT ts, origin, kind FROM events WHERE seq = ?").get(seq) as { ts: string; origin: string; kind: string } | null;
  return r ? lineOf(seq, r.ts, r.origin, r.kind) : undefined;
}

function sourceOf(dataDir: string, work: string, about: About, changed: number[]): BackupSource & { close(): void } {
  const path = join(dataDir, "ducter.db");
  const db = new Database(path, constants.SQLITE_OPEN_READWRITE); // to read it with its -wal; it writes nothing
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = 1");
  const rows = db.query("SELECT seq, ts, persona, stream, origin, kind, body, supersedes FROM events WHERE seq >= ? ORDER BY seq LIMIT ?");
  const unread: string[] = [];
  const all = [...carried(dataDir, { includeBrowser: false, platform: process.platform, env: process.env, unread: (p) => void unread.push(p.split(sep).join("/")) })].filter((f) => !OWN.has(f.path));
  const sizeAt = (p: string) => statSync(p, { throwIfNoEntry: false })?.size ?? 0;
  const snapshot = (name: string, abs: string): SourceFile => {
    const to = join(work, name.replaceAll("/", "_"));
    let made = false;
    const make = () => (rmSync(to, { force: true }), snapshotDb(abs, to), (made = true));
    return { path: name, size: sizeAt(abs), read: async (o, l) => (made || here(name, make), part(to, o, l)) };
  };
  return {
    about,
    size: all.reduce((n, f) => n + sizeAt(f.abs), sizeAt(join(dataDir, "devices.db"))),
    log: {
      // The events are about a third of their file (research/335 §4).
      size: Math.round((sizeAt(path) + sizeAt(`${path}-wal`)) / 3),
      file: sizeAt(path),
      head() {
        const to = join(work, "tables.db");
        const seq = copyTables(path, to);
        return { seq, tables: { path: "tables.db", size: sizeAt(to), read: async (o, l) => part(to, o, l) } };
      },
      line: (seq) => lineAt(db, seq),
      rows: (from, limit) => rows.values(from, limit) as LogRow[],
      changed,
    },
    *files() {
      if (existsSync(join(dataDir, "devices.db"))) yield snapshot("devices.db", join(dataDir, "devices.db"));
      for (const f of all) {
        const is = lstatSync(f.abs, { throwIfNoEntry: false });
        if (!is) continue; // gone since
        if (f.kind === "db") yield snapshot(f.path, f.abs);
        else if (f.plain) {
          let open: Buffer | undefined;
          yield { ...fileAt(f.path, f.abs), saved: true, read: async (o, l) => (open ??= here(f.path, f.plain!)).subarray(o, o + l) };
        } else yield fileAt(f.path, f.abs);
      }
    },
    unread: () => unread,
    close: () => db.close(),
  };
}

export function aboutHome(dataDir: string, redo: BundleItem[]): About {
  const text = (f: string) => (existsSync(join(dataDir, f)) ? readFileSync(join(dataDir, f), "utf8").trim() : "");
  const partner = read<{ name?: unknown }>(dataDir, "persona.json")?.name;
  const machine = machineId();
  return {
    computer: text("device-name") || thisComputer(),
    os: process.platform === "darwin" || process.platform === "linux" ? process.platform : "other",
    partner: typeof partner === "string" && partner.trim() ? partner.trim() : "Ducter",
    left: { dir: resolve(dataDir), ...(machine ? { machine } : {}) },
    redo,
    version: DUCTER_VERSION,
    schema: SCHEMA_VERSION,
  };
}

/** What was forgotten here since the backups last heard of it, and up to where that is. */
function forgotten(dataDir: string, after: BackupStatus["forgot"]): { seqs: number[]; mark: NonNullable<BackupStatus["forgot"]>; same: (m: NonNullable<BackupStatus["forgot"]>) => boolean } {
  const none = { n: 0, seq: 0 };
  const db = new Database(join(dataDir, "ducter.db"), constants.SQLITE_OPEN_READWRITE);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = 1");
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forgotten'").get()) return { seqs: [], mark: none, same: () => false };
    // After a power cut or with an older copy of this folder the numbers begin again before that mark: then all of them.
    const rows = db.query("SELECT n, seq FROM forgotten ORDER BY n").all() as { n: number; seq: number }[];
    const same = (m: { n: number; seq: number }) => rows.some((r) => r.n === m.n && r.seq === m.seq);
    const from = after && same(after) ? after.n : 0;
    return { seqs: [...new Set(rows.filter((r) => r.n > from).map((r) => r.seq))], mark: rows.at(-1) ?? none, same };
  } finally {
    db.close();
  }
}

/** Asking every agent whether it is signed in starts each of their programs (20 s of a night): once a week is enough. */
async function redoOf(work: string, o: EngineOpts, now: number): Promise<BundleItem[]> {
  if (!o.redo) return [];
  const had = read<{ at: number; redo: BundleItem[] }>(work, "redo.json");
  if (had && Math.abs(now - had.at) < 7 * 86_400_000) return had.redo;
  const redo = await o.redo().catch(() => undefined);
  if (redo) writeDurable(join(work, "redo.json"), { at: now, redo });
  return redo ?? had?.redo ?? [];
}

// ---------- one night ----------

export type RunResult =
  | { ok: true; at: string; sent: number; name: string }
  /** `quiet`: nothing is wrong: another one is at it, this folder isn't a home now, or backups are off. */
  | { ok: false; quiet: true }
  | { ok: false; why: BackupWhy };

class Stopped extends Error {}
/** A night was missed. */
export const OVERDUE = 36 * 3_600_000;
/** So many of the files that were there, and more than half of them, not here any more: worth a word. */
const MANY = 10;

/** Works for `share` of the time, so whatever else runs on this computer has the rest. */
function pace(share: number): () => Promise<void> {
  let from = performance.now();
  return async () => {
    const worked = performance.now() - from;
    if (share < 1) await Bun.sleep(Math.min(2000, worked * (1 / share - 1)));
    from = performance.now();
  };
}

export async function runBackup(dataDir: string, o: EngineOpts & { said?: (done: number, size: number) => void } = {}): Promise<RunResult> {
  const now = (o.now ?? Date.now)();
  const home = () => moveStand(dataDir) === "home" && existsSync(join(dataDir, "ducter.db"));
  let source: ReturnType<typeof sourceOf> | undefined;
  let unlock: (() => void) | undefined;
  let inUse: Where | undefined;
  /** What is written down at the end is of that place, not of one that was chosen meanwhile. */
  const still = () => Boolean(inUse && isAt(readConfig(dataDir), inUse));
  try {
    if (!home()) return { ok: false, quiet: true };
    unlock = sendLock(dataDir, BACKUP_LOCK);
    if (!unlock) {
      // Somebody is at it. Not for days: then that one is stuck, and nobody else would say so.
      const c = readConfig(dataDir);
      const since = c?.on && (Date.parse(readStatus(dataDir).last?.at ?? "") || c.began?.[placeId(c.on.where)]?.at);
      if (!since || now - since < OVERDUE) return { ok: false, quiet: true };
      noteTrouble(dataDir, "failed", now);
      return { ok: false, why: "failed" };
    }
    readNext(dataDir); // a change that was cut off is finished first
    const c = readConfig(dataDir);
    if (!c?.on || read<NextPlace>(dataDir, BACKUP_NEXT)?.ready) return { ok: false, quiet: true };
    inUse = c.on.where;
    const status = readStatus(dataDir);
    const work = join(dataDir, BACKUP_WORK);
    mkdirSync(work, { recursive: true, mode: 0o700 });
    const master = readMaster(dataDir);
    if (!master) throw new Error("the backups' key isn't here");
    const { where } = c.on;
    const place = openWhere(where, bucketKey(dataDir), o);
    const keys = await keysThere(place);
    const { lock } = keys;
    if (lock && isKeyFile(lock) && !isKeyOf(master, lock)) throw new PlaceError("another");
    const shelf = await new Shelf(place, keyFrom(master), o.now, listCache(join(work, `lists-${placeId(where)}`))).open(status.last ? [status.last.name] : []);
    if ((await whose(master, lock, place, shelf)) === "theirs") throw new PlaceError("another");
    // Emptied since, damaged, or a new passphrase that was still on its way: what the person wrote down has to open it.
    await settleKeys(dataDir, where, place, keys);

    const seen = { ...newSeen(), ...read<Seen>(work, basename(readFileOf(dataDir, where))) };
    // A list this Ducter hasn't met there can hold anything it was ever told to forget.
    const met = shelf.lists.every((x) => seen.sure?.lists.includes(x.name));
    const { seqs, mark, same: goesOnFrom } = forgotten(dataDir, met ? status.forgot : undefined);
    source = sourceOf(dataDir, work, aboutHome(dataDir, await redoOf(work, o, now)), seqs);
    const sleep = pace(o.share ?? 0.25);
    const rest = async () => {
      if (!home()) throw new Stopped();
      await sleep();
    };
    const later = (e: unknown) => e instanceof StoreError && (e.why === "locked" || e.why === "key_refused");
    const w: Work = { shelf, source, now, seen, rest, ...(o.pieceBytes ? { pieceBytes: o.pieceBytes } : {}), ...(o.said ? { said: o.said } : {}) };
    const save = () => writeDurable(readFileOf(dataDir, where), seen);
    // One under this name that this Ducter never made and that isn't its past: this folder was put back as it was once, or a
    // copy of it runs as well. Which, nobody can tell yet. Under a name of its own from here on, the next one of the other is told apart.
    const last0 = status.last ? numberOf(status.last.name) : 0;
    const me = { writer: c.writer, now, ...(c.began?.[placeId(where)] ? { began: c.began[placeId(where)]! } : {}) };
    const other = await anotherAt(shelf.lists.map((x) => x.name), (name) => shelf.lists.find((x) => x.name === name)!.b, me, source.log.line);
    const strange = !other && shelf.lists.some((x) => writerOf(x.name) === c.writer && numberOf(x.name) > last0 && !isPast(x.b, source!.log));
    const as = strange ? anewWriter(c, now) : c;
    const mine = strange ? { ...as, began: { ...as.began, [placeId(where)]: { n: Math.max(...shelf.lists.map((x) => numberOf(x.name))), at: now } } } : c;
    if (strange && still()) writeConfig(dataDir, { ...readConfig(dataDir)!, writer: mine.writer, began: mine.began! });
    const r = await writeBackup({ ...w, writer: mine.writer, ...(mine.began?.[placeId(where)] ? { began: mine.began[placeId(where)]! } : {}), ...(status.last ? { last: status.last.name } : {}), ...(status.same ? { same: status.same } : {}) });
    if (!r.ok) throw new PlaceError("another", r.backup.at);
    const last = { at: r.backup.at, sent: r.sent, name: r.name };
    const at = last.at;
    const is: BackupStatus = { last, same: r.name, tried: at, ...(status.forgot ? { forgot: status.forgot } : {}), ...(status.forgotOnce ? { forgotOnce: status.forgotOnce } : {}), flaws: { ...status.flaws } };
    const flaws = is.flaws!;
    delete flaws.skipped;
    if (r.backup.skipped) (flaws.skipped = someOf(r.backup.skipped)), (flaws.since ??= at);
    else delete flaws.since;
    if (r.away.paths.length >= MANY && r.away.paths.length > r.away.of / 2) flaws.away = { ...someOf(r.away.paths), at };
    if (!still()) throw new Stopped();
    writeStatus(dataDir, is);

    // It is made: what comes after is done again the next night if it doesn't work out now, and none of it holds up another.
    let unread: string[] = [];
    const after: [string, () => Promise<void>][] = [
      [
        "forgetting",
        async () => {
          if (seqs.length) (flaws.kept ??= at);
          if (seqs.length && !(await forgetRows({ ...w, seqs, later }))) return void (met || (delete is.forgot, delete is.forgotOnce));
          const once = status.forgotOnce;
          is.forgot = once && goesOnFrom(once) ? once : is.forgot;
          is.forgotOnce = mark;
          if (!seqs.length || (once?.n === mark.n && once.seq === mark.seq)) (is.forgot = mark), delete is.forgotOnce;
          delete flaws.kept;
        },
      ],
      ["reading back", async () => void (await check({ ...w, save }))],
      [
        "clearing",
        async () => {
          if ("root" in where) sweepFolder(where.root, now);
          const { gone, out, lost, again } = await clear({ ...w, later, save });
          delete flaws.again;
          if (again.files.length || again.backups.length) flaws.again = { ...(again.files.length ? { files: someOf(again.files) } : {}), ...(again.backups.length ? { backups: again.backups } : {}) };
          unread = lost;
          if (out.length) flaws.out = out;
          else delete flaws.out;
          const told = new Set(flaws.gone?.map((x) => x.at));
          if (gone.length) flaws.gone = [...(flaws.gone ?? []), ...gone.filter((x) => !told.has(x)).map((x) => ({ at: x, found: at }))];
        },
      ],
    ];
    for (const [what, f] of after)
      try {
        await f();
      } catch (e) {
        if (e instanceof Stopped) throw e;
        console.warn(`[backup] made, but the ${what} waits for the next one: ${(e as Error).message}`);
        if (e instanceof StoreError && (e.why === "unreachable" || e.why === "not_there")) break;
      }
    const lost = [...new Set(shelf.lists.flatMap(({ b }) => b.lost ?? []).concat(unread))];
    if (lost.length) flaws.lost = someOf(lost);
    else delete flaws.lost;
    flaws.gone = flaws.gone?.filter((x) => now - Date.parse(x.found) < 30 * 86_400_000);
    if (!flaws.gone?.length) delete flaws.gone;
    if (flaws.away && now - Date.parse(flaws.away.at) > 30 * 86_400_000) delete flaws.away;
    if (!Object.keys(flaws).length) delete is.flaws;
    if (!still()) throw new Stopped();
    writeStatus(dataDir, is);
    return { ok: true, ...last };
  } catch (e) {
    if (e instanceof Stopped || !home()) return { ok: false, quiet: true };
    const why = whyOf(e);
    if (why === "failed") console.warn(`[backup] ${(e as Error).message}`);
    try {
      if (inUse && !still()) return { ok: false, quiet: true };
      noteTrouble(dataDir, why, now);
    } catch {} // a full disk: whoever started this keeps it in mind (backup-door.ts)
    return { ok: false, why };
  } finally {
    source?.close();
    unlock?.();
  }
}
/** `s` after one more try that failed. */
export function troubled(s: BackupStatus, why: BackupWhy, now: number): BackupStatus {
  const at = new Date(now).toISOString();
  return { ...s, tried: at, trouble: { why, since: s.trouble?.since ?? at, days: [...new Set([...(s.trouble?.days ?? []), at.slice(0, 10)])].slice(-30), tries: (s.trouble?.tries ?? 0) + 1 } };
}
export const noteTrouble = (dataDir: string, why: BackupWhy, now: number): void => writeStatus(dataDir, troubled(readStatus(dataDir), why, now));
/** As a screen has it. What was to be forgotten is said once it has taken longer than a damaged piece takes to go. */
export function flawsOf(s: BackupStatus, now: number): Flaws | undefined {
  const f = s.flaws;
  if (!f) return undefined;
  const kept = f.kept && now - Date.parse(f.kept) > (BAD_DAYS + 1) * 86_400_000 ? f.kept : undefined;
  const gone = [...new Set([...(f.gone ?? []).map((x) => x.at), ...(f.out ?? [])])].sort();
  const out: Flaws = { ...(f.skipped ? { skipped: f.skipped } : {}), ...(f.lost ? { lost: f.lost } : {}), ...(gone.length ? { gone } : {}), ...(kept ? { kept } : {}), ...(f.again ? { again: f.again } : {}) };
  return Object.keys(out).length ? out : undefined;
}
/** Seven days with a try in each, and none that worked. */
export const TOO_LONG = 7;

// ---------- where ----------

export interface Picked {
  place: BackupPlace;
  where: Where;
  key?: BucketKey;
}
/** A folder and what of ours is in it; `free` names one that isn't there yet. */
interface Spot {
  where: Where;
  store: PieceStore;
  /** key.json there. Without it, or with a file that isn't one, something of a Ducter's is there all the same. */
  keys: KeysThere;
  /** Made just now, so nothing can be in it that doesn't show. */
  made?: boolean;
}
/** Anything of a Ducter's, whoever's: such a place isn't free. */
const holds = async (store: PieceStore) => (await store.list("m/")).some((x) => ours(x.name)) || (await store.list("p/")).some((x) => ours(x.name));

/** The folder or bucket a pick means. Nothing is made there. */
async function meant(dataDir: string, pick: PlacePick, o: EngineOpts): Promise<{ place: Omit<BackupPlace, "at">; dirs: string[]; /** That folder of ours itself was named. */ only?: string } | { place: BackupPlace; bucket: Omit<Bucket, "prefix">; key: BucketKey }> {
  if ("bucket" in pick) {
    const at = bucketAt(pick.bucket);
    const key = { id: pick.bucket.id.trim(), secret: pick.bucket.secret.trim() };
    if (!at || !key.id || !key.secret || /\s/.test(key.id + key.secret)) throw new PlaceError("bad_place");
    const bucket = await findBucket(at, key, o.store);
    return { place: { kind: "bucket", name: bucket.bucket, at: bucket.endpoint }, bucket, key };
  }
  const known = await findPlaces({ ...o.places, dataDir });
  if ("offer" in pick) {
    const f = known.find((k) => k.id === pick.offer);
    if (!f) throw new PlaceError("not_there");
    return { place: placeOf(f), dirs: inside(f) };
  }
  let path = pick.folder.trim();
  if (!isAbsolute(path)) throw new PlaceError("bad_place");
  const st = attempt(() => statSync(path, { throwIfNoEntry: false }));
  if (!st) throw new PlaceError("not_there");
  if (!st.isDirectory()) throw new PlaceError("bad_place");
  path = realpathSync(path);
  const only = isPlace(path) ? path : undefined;
  if (only) path = resolve(path, "..");
  if (existsSync(dataDir) && (path + sep).startsWith(realpathSync(dataDir) + sep)) throw new PlaceError("bad_place"); // in what it keeps
  const drive = known.find((k) => k.path === path);
  return { place: describe(path, dataDir, known), dirs: drive && !only ? inside(drive) : [path], ...(only ? { only } : {}) };
}
const placeOf = ({ kind, name, app, account }: Found) => ({ kind, name, ...(app ? { app } : {}), ...(account ? { account } : {}) });
/** The system's refusal, in our words. */
function attempt<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    const code = (e as { code?: string }).code;
    throw code === "EPERM" || code === "EACCES" ? new PlaceError("not_allowed") : code === "ENOENT" || code === "ENOTDIR" ? new PlaceError("not_there") : e;
  }
}
const inside = (f: Found) => attempt(() => insides(f));

/** A folder of a Ducter's, by its name or by what is in it: people copy and rename folders, and a drive names a second one its own way. */
function isPlace(path: string): boolean {
  if (isOurs(basename(path))) return true;
  try {
    if (KEY_FILES.some((f) => (statSync(join(path, f), { throwIfNoEntry: false })?.size ?? Infinity) < 65_536 && isKeyFile(readFileSync(join(path, f))))) return true;
    return lstatSync(join(path, "m"), { throwIfNoEntry: false })?.isDirectory() === true && readdirSync(join(path, "m")).some((n) => ours(`m/${n.replace(/^\.(.+)\.icloud$/, "$1")}`));
  } catch {
    return false;
  }
}
const PREFIX = (n: number) => (n === 1 ? "ducter-backup/" : `ducter-backup-${n}/`);
const FOLDER = (n: number) => (n === 1 ? OUR_FOLDER : `${OUR_FOLDER} ${n}`);

/** Every folder of a Ducter's there. */
export async function spotsOf(dataDir: string, pick: PlacePick, o: EngineOpts): Promise<{ place: Omit<BackupPlace, "at">; spots: Spot[]; next: (/** Never here. */ not?: Where) => Spot; key?: BucketKey; at: (w: Where) => string }> {
  const m = await meant(dataDir, pick, o);
  const spots: Spot[] = [];
  if ("bucket" in m) {
    const spot = (prefix: string): Spot => ((where) => ({ where, store: openWhere(where, m.key, o), keys: { files: [] }, made: true }))({ bucket: { ...m.bucket, prefix } });
    // All there are, by the bucket's own word: the first can be gone while a later one is in use.
    const all = (await bucketStore({ ...m.bucket, prefix: "" }, m.key, { ...o.store, ...(o.alive ? { alive: o.alive } : {}) }).folders("ducter-backup")).filter((f) => /^ducter-backup(-\d+)?\/$/.test(f));
    const used = new Set<string>();
    for (const prefix of all) {
      const s = spot(prefix);
      const keys = await keysThere(s.store);
      if (keys.lock || (await holds(s.store))) used.add(prefix), spots.push({ ...s, keys, made: false });
    }
    const next = (not?: Where) => {
      let n = 1;
      while (used.has(PREFIX(n)) || (not && placeId(spot(PREFIX(n)).where) === placeId(not))) n++;
      return spot(PREFIX(n));
    };
    return { place: m.place, spots, next, key: m.key, at: () => m.place.at };
  }
  const used = new Set<string>();
  for (const dir of m.dirs) {
    for (const name of attempt(() => readdirSync(dir)).filter((n) => isPlace(join(dir, n)))) {
      const root = join(dir, name);
      used.add(root);
      const store = openWhere({ root }, undefined, o);
      const keys = await keysThere(store);
      if (keys.lock || (await holds(store))) spots.push({ where: { root }, store, keys });
      // One of ours that never got its key: a kill while it was set up.
      else used.delete(root);
    }
  }
  const next = (not?: Where): Spot => {
    let last: unknown;
    for (const dir of m.dirs)
      for (let n = 1; ; n++) {
        const root = join(dir, FOLDER(n));
        if (used.has(root) || (not && placeId({ root }) === placeId(not))) continue;
        try {
          const made = !existsSync(root);
          if (made) mkdirSync(root, { mode: 0o700 });
          // In a drive's folder it can be there all the same, and come down later.
          return { where: { root }, store: openWhere({ root }, undefined, o), keys: { files: [] }, made: made && m.place.kind !== "drive" };
        } catch (e) {
          last = e; // Google's own top levels take nothing: the next one
          break;
        }
      }
    return attempt(() => {
      throw last;
    });
  };
  // A folder that was named is the one that is meant, also when it holds nothing.
  const { only } = m;
  const named = only ? spots.filter((x) => "root" in x.where && x.where.root === only) : spots;
  return { place: m.place, spots: named, next, at: (w) => ("root" in w ? w.root : "") };
}

/** The one that goes on in a folder of ours, when it isn't this one (anotherAt). */
async function goesOn(dataDir: string, x: Spot, key: BackupKey, me: { writer: string; began?: Began; now: number }): Promise<Backup | undefined> {
  const names = (await x.store.list("m/")).map((l) => l.name).filter(ours).sort().reverse();
  const log = join(dataDir, "ducter.db");
  const db = existsSync(log) ? new Database(log, constants.SQLITE_OPEN_READWRITE) : undefined;
  try {
    db?.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = 1");
    return await anotherAt(names, (n) => readBackup(x.store, key, n).catch((e) => (e instanceof DamagedError ? undefined : Promise.reject(e))), me, (seq) => (db ? lineAt(db, seq) : undefined));
  } finally {
    db?.close();
  }
}

export type SetUp = { ok: true; place: BackupPlace; /** Made now, to be shown once. */ passphrase?: string; /** It waits for that to be written down (NextPlace). */ next?: true } | { ok: false; why: BackupWhy; last?: string };

/** Checks a place and makes it the one. Until its last step nothing here changes, and backups go on where they were. */
export async function setUpBackup(dataDir: string, pick: PlacePick, o: EngineOpts & { beside?: boolean; /** A new key, and a folder of its own (NextPlace). */ fresh?: boolean } = {}): Promise<SetUp> {
  try {
    const at = await spotsOf(dataDir, pick, o);
    // The key first, on this disk: one that is there and not here opens nothing.
    readNext(dataDir);
    let master = readMaster(dataDir);
    const anew = Boolean(o.fresh && master);
    if (!master) writeMaster(dataDir, (master = newMaster()));
    const was = readConfig(dataDir);
    // Beside: a folder of its own in any case. Else ours, and of several the one in use, or the one that was last.
    let spot: Spot | undefined;
    let best = -1;
    let other: Backup | undefined;
    const me = was?.writer ?? newWriter();
    let theirs: Spot | undefined;
    // A folder of ours that never got to be one, or was thought better of: nothing is in it but a key nobody took, so it is free.
    let free: Spot | undefined;
    for (const x of at.spots) if (x.keys.lock && was?.undone?.includes(readKeyFile(x.keys.lock)?.id ?? "") && !(await holds(x.store))) free ??= x;
    for (const x of o.beside ? [] : at.spots) {
      if (x === free) continue;
      if ((await whose(master, x.keys.lock, x.store)) !== "ours") {
        theirs ??= x;
        continue;
      }
      // Ours by its key, and yet somebody else's by now: a Ducter that was started from one of these goes on there.
      const taken = await goesOn(dataDir, x, keyFrom(master), ((began) => ({ writer: me, now: (o.now ?? Date.now)(), ...(began ? { began } : {}) }))(was?.began?.[placeId(x.where)]));
      if (taken) {
        other = !other || taken.at > other.at ? taken : other;
        continue;
      }
      const score = was?.on && placeId(was.on.where) === placeId(x.where) ? Infinity : Math.max(0, ...(await x.store.list("m/")).map((l) => l.at));
      if (score > best) (spot = x), (best = score);
    }
    // Backups go on where they are until its passphrase is written down: never the same folder, also when somebody deleted that.
    if (anew && !other && (spot || !theirs)) return await newPlace(dataDir, at, free ?? at.next(was?.on?.where), o);
    const mine = Boolean(spot);
    if (!spot && other) throw new PlaceError("another", other.at);
    if (!spot && theirs) {
      const lists = await theirs.store.list("m/");
      const last = lists.reduce((t, x) => Math.max(t, x.at), 0);
      throw new PlaceError("another", last ? new Date(last).toISOString() : undefined);
    }
    spot ??= free ?? at.next();
    const place: BackupPlace = { ...at.place, at: at.at(spot.where) };
    const into = spot;
    const { lock, passphrase, fresh, before } = await overKeys(dataDir, async () => {
      // The passphrase the person has goes on opening all of it, wherever they go next.
      const sure = sureIn(readConfig(dataDir));
      const there = locksIn(master, into.keys);
      const goesOn = sure.length > 0 && (was?.on || (mine && there.some((l) => sure.some((x) => x.salt === l.salt))));
      const never = was && !was.written ? was.fresh : undefined;
      const beside = joinLocks(sure, there.filter((l) => l.salt !== never));
      const made = goesOn ? undefined : ((passphrase) => ({ passphrase, ...lockMaster(master, passphrase, beside, [...sure, ...there, ...mineIn(was)]) }))(newPassphrase());
      const lock = made?.file ?? lockFile(master, beside);
      // Beside whatever opens it now: this may yet fail, and then that place is as it was. The first backup there takes an older one out.
      const held = readKeyFile(lock)!.locks;
      const both = lockFile(master, [...held, ...there.filter((l, i) => l.salt !== never && !held.some((x) => x.salt === l.salt) && there.findIndex((x) => x.salt === l.salt) === i)]);
      // It takes, keeps and gives back. key.json first: of two at once, whose it is then is whose place it is.
      await putKeys(into.store, into.keys, both);
      return { lock, passphrase: made?.passphrase, fresh: made?.lock.salt, before: sure.length > 0 };
    });
    const lists = (await spot.store.list("m/")).filter((x) => ours(x.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
    const newest = lists[0];
    const stays = Boolean(was?.on && placeId(was.on.where) === placeId(spot.where));
    if (!mine) await leaveNote(spot.store);
    // When it began there before still counts. Its number only as far as there is one: in a folder made anew they start again.
    const top = newest ? numberOf(newest.name) : 0;
    const then = was?.began?.[placeId(spot.where)];
    const began = { ...was?.began, [placeId(spot.where)]: { n: Math.min(top, then?.n ?? top), at: then?.at ?? (o.now ?? Date.now)() } };
    const config: BackupConfig = { v: 1, on: { place, where: spot.where }, writer: me, began, lock: lock.toString("base64"), written: !passphrase, ...(fresh ? { fresh, ...(before ? { before } : {}) } : {}) };
    const made = !mine && Boolean(spot.made);
    const had = readStatus(dataDir);
    const forgot = stays ? had.forgot : mine || !existsSync(join(dataDir, "ducter.db")) ? undefined : forgotten(dataDir, undefined).mark;
    const status: BackupStatus = { ...(newest ? { last: { at: new Date(newest.at).toISOString(), sent: 0, name: newest.name } } : {}), ...(forgot ? { forgot } : {}), ...(stays && had.flaws ? { flaws: had.flaws } : {}), ...(stays && had.same ? { same: had.same } : {}) };
    if (at.key) {
      // Killed between the two, a night would go to one bucket with the other's key.
      writeDurable(join(dataDir, BACKUP_NEXT), { place, where: spot.where, began: began[placeId(spot.where)]!, master: master.toString("base64"), lock: config.lock, key: at.key, ready: true, ...(made ? { made } : {}), as: { config, status, stays } } satisfies NextPlace);
      for (const until = performance.now() + 30_000; !takeNext(dataDir) && performance.now() < until; ) await Bun.sleep(50); // later, whoever looks first does it
    } else {
      if (!stays) forgetPlaces(dataDir);
      writeConfig(dataDir, config);
      if (made) rememberPlace(dataDir, spot.where, madeHere());
      writeBucketKey(dataDir, undefined);
      dropNext(dataDir);
      writeStatus(dataDir, status);
      if (was?.on && !stays) writeSaid(dataDir, { ...readSaid(dataDir), tell: { what: "place", place: place.name, was: was.on.place.name } });
    }
    return { ok: true, place, ...(passphrase ? { passphrase } : {}) };
  } catch (e) {
    const why = whyOf(e);
    if (why === "failed") console.warn(`[backup] setting up: ${(e as Error).message}`);
    return { ok: false, why, ...(e instanceof PlaceError && e.last ? { last: e.last } : {}) };
  }
}
/** The new place with its new key, and proof that its passphrase opens what is there. What is in use stays so (NextPlace). */
async function newPlace(dataDir: string, at: Awaited<ReturnType<typeof spotsOf>>, { where, store, made }: Spot, o: EngineOpts): Promise<SetUp> {
  const [master, passphrase] = [newMaster(), newPassphrase()];
  const { file } = lockMaster(master, passphrase);
  const c = readConfig(dataDir);
  if (c) writeConfig(dataDir, { ...c, undone: [...(c.undone ?? []), idOf(master)].slice(-20) });
  await putProven(store, file, master, passphrase);
  await leaveNote(store);
  const place: BackupPlace = { ...at.place, at: at.at(where) };
  writeDurable(join(dataDir, BACKUP_NEXT), { place, where, began: { n: 0, at: (o.now ?? Date.now)() }, master: master.toString("base64"), lock: file.toString("base64"), ...(at.key ? { key: at.key } : {}), ...(made ? { made } : {}) } satisfies NextPlace);
  return { ok: true, place, passphrase, next: true };
}
async function putProven(store: PieceStore, file: Buffer, master: Buffer, passphrase: string): Promise<void> {
  for (const f of KEY_FILES) {
    await store.put(f, file);
    const got = await store.get(f);
    if (!got || !openMaster(got, passphrase)?.equals(master)) throw new StoreError("failed", "it gave back something else");
  }
}
/**
 * Another passphrase for the same key. key.json opens with both until the person says the new one is written down
 * (confirmLock), so neither an answer that got lost nor a kill anywhere leaves them with one that opens nothing.
 */
export async function newLock(dataDir: string, o: EngineOpts = {}): Promise<{ ok: true; passphrase: string } | { ok: false; why: BackupWhy }> {
  try {
    const next = readNext(dataDir);
    if (next) {
      // Nobody has said they have the one it was made with, and nothing is there yet: only this one opens it.
      const [key, passphrase] = [Buffer.from(next.master, "base64"), newPassphrase()];
      const { file } = lockMaster(key, passphrase);
      await putProven(openWhere(next.where, next.key, o), file, key, passphrase);
      if (!readNext(dataDir)) throw new Error("not any more");
      writeDurable(join(dataDir, BACKUP_NEXT), { ...next, handed: undefined, lock: file.toString("base64") } satisfies NextPlace);
      return { ok: true, passphrase };
    }
    const on = readConfig(dataDir)?.on;
    const master = readMaster(dataDir);
    if (!on || !master) throw new Error("backups are off");
    const store = openWhere(on.where, bucketKey(dataDir), o);
    return await overKeys(dataDir, async () => {
      const c = readConfig(dataDir)!;
      if (!isAt(c, on.where) || !readMaster(dataDir)?.equals(master)) throw new Error("not any more");
      const there = await keysThere(store);
      if ((await whose(master, there.lock, store)) === "theirs") throw new PlaceError("another");
      const never = c.written ? undefined : c.fresh;
      const passphrase = newPassphrase();
      const all = joinLocks(mineIn(c), locksIn(master, there));
      const made = lockMaster(master, passphrase, all.filter((l) => l.salt !== never), all);
      const next: BackupConfig = { ...c, lock: made.file.toString("base64"), written: false, handed: undefined, fresh: made.lock.salt, ...(c.written || c.before ? { before: true as const } : {}) };
      writeConfig(dataDir, next);
      try {
        await putKeys(store, there, made.file);
      } catch (e) {
        // Whether it got there or not, the one before opens it.
        if (readConfig(dataDir)?.lock === next.lock) writeConfig(dataDir, c);
        throw e;
      }
      return { ok: true as const, passphrase };
    });
  } catch (e) {
    return { ok: false, why: whyOf(e) };
  }
}

/** No more backups. What is there stays, and so does its key here: turned on again there, they go on. */
export function stopBackups(dataDir: string): void {
  readNext(dataDir);
  dropNext(dataDir);
  const c = readConfig(dataDir);
  if (!c?.on) return;
  const last = readStatus(dataDir).last?.at;
  const { on, ...rest } = c;
  writeConfig(dataDir, { ...rest, left: { ...on, ...(last ? { last } : {}) } });
  writeBucketKey(dataDir, undefined);
  rmSync(join(dataDir, BACKUP_STATUS), { force: true });
}
