// D1212 (design/backup.md): this Ducter's backups: where they go, one night's work, and the passphrase. Everything here
// runs in a process of its own (backup-job.ts), never in the one that serves: a disk that hangs, or a gigabyte to read,
// is nobody's wait. Killed at any moment, the next one goes on.
//
//   backup.json         where, and whose they are. Moves along
//   backup.key          the backups' own key, 0600: a night never asks for the passphrase. Moves along
//   backup-status.json  the last one, and what is in the way since
//   backup-work/        lists read before, the small tables on their way; stays with this computer
import { constants, Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import type { BackupPlace, BackupWhy, PlacePick } from "@ducter/protocol/src/backup.ts";
import { dropKey, readKeys, writeKey } from "@ducter/protocol/src/keys.ts";
import { DUCTER_VERSION } from "@ducter/protocol/src/version.ts";
import { describe, findPlaces, insides, isOurs, OUR_FOLDER, type Found, type PlacesInput } from "./backup-places.ts";
import { type About, type BackupSource, forgetRows, GoneError, isKeyOf, KEY_FILE, keyFrom, lineOf, lockMaster, type LogRow, newMaster, NewerError, type PieceStore, type SourceFile, sweep, writeBackup } from "./backup-pieces.ts";
import { type Bucket, bucketAt, type BucketKey, type BucketOpts, bucketStore, findBucket, folderStore, StoreError, sweepFolder } from "./backup-store.ts";
import { SCHEMA_VERSION } from "./log.ts";
import { machineId } from "./machine.ts";
import { type BundleItem, carried, newPassphrase, snapshotDb } from "./move-bundle.ts";
import { moveStand, sendLock, writeDurable } from "./move-state.ts";
import { thisComputer } from "./this-computer.ts";

export const BACKUP_FILE = "backup.json";
export const BACKUP_KEY = "backup.key";
export const BACKUP_STATUS = "backup-status.json";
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
  /** key.json as it is there, locked with the passphrase, for the next place. */
  lock: string;
  /** The person has written the passphrase down. */
  written: boolean;
  /** The backup this one was started from. */
  after?: string;
}
export interface BackupStatus {
  last?: { at: string; sent: number; name: string };
  /** `days`: each with a try that failed. `tries`: how many in a row. */
  trouble?: { why: BackupWhy; since: string; days: string[]; tries: number };
  tried?: string;
  /** Up to where what was forgotten here has left the backups too (log.ts forgetIn). */
  forgot?: number;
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
const writeStatus = (dataDir: string, s: BackupStatus) => writeDurable(join(dataDir, BACKUP_STATUS), s);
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
  renameSync(`${path}.tmp`, path);
}
export function writeBucketKey(dataDir: string, key: BucketKey | undefined): void {
  if (key) writeKey(dataDir, BUCKET_ID, key.id), writeKey(dataDir, BUCKET_SECRET, key.secret);
  else dropKey(dataDir, BUCKET_ID), dropKey(dataDir, BUCKET_SECRET);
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
  /** Test seam: before each thing asked of the place (not a list). */
  step?: (what: string) => Promise<void> | void;
}

/** What went wrong, in the word the screens have. */
export function whyOf(e: unknown): BackupWhy {
  if (e instanceof PlaceError) return e.why;
  if (e instanceof NewerError) return "newer";
  if (e instanceof StoreError) return e.why === "locked" ? "key_refused" : e.why;
  return "failed";
}
export class PlaceError extends Error {
  constructor(
    readonly why: BackupWhy,
    readonly last?: string,
  ) {
    super(why);
  }
}

export function openWhere(w: Where, key: BucketKey | undefined, o: EngineOpts = {}): PieceStore {
  const store = "root" in w ? folderStore(w.root) : key ? bucketStore(w.bucket, key, o.store) : undefined;
  if (!store) throw new StoreError("key_refused", "no key here");
  if (!o.step) return store;
  const { put, del, get } = store;
  return { ...store, get: async (n) => (await o.step!(`get ${n}`), get(n)), put: async (n, b) => (await o.step!(`put ${n}`), put(n, b)), del: async (n) => (await o.step!(`del ${n}`), del(n)) };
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

/** The lists, kept here once seen: a drive that took their content out of this computer isn't asked for it every night. */
function remembering(store: PieceStore, dir: string): PieceStore {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = (name: string) => join(dir, basename(name));
  const keep = (name: string, bytes: Uint8Array) => {
    writeFileSync(`${at(name)}.tmp`, bytes, { mode: 0o600 });
    renameSync(`${at(name)}.tmp`, at(name));
  };
  return {
    ...store,
    async put(name, bytes) {
      await store.put(name, bytes);
      if (name.startsWith("m/")) keep(name, bytes);
    },
    async get(name) {
      if (name.startsWith("m/") && existsSync(at(name))) return new Uint8Array(readFileSync(at(name)));
      const bytes = await store.get(name);
      if (bytes && name.startsWith("m/")) keep(name, bytes);
      return bytes;
    },
    async list(prefix) {
      const all = await store.list(prefix);
      if (prefix === "m/") {
        const there = new Set(all.map((x) => basename(x.name)));
        for (const n of readdirSync(dir)) if (!there.has(n)) rmSync(join(dir, n), { force: true });
      }
      return all;
    },
  };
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

const part = (path: string, offset: number, length: number): Uint8Array => {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch (e) {
    throw (e as { code?: string }).code === "ENOENT" ? new GoneError(path) : e;
  }
  try {
    const b = Buffer.alloc(Math.min(length, Math.max(0, statSync(path).size - offset)));
    return b.subarray(0, readSync(fd, b, 0, b.length, offset));
  } finally {
    closeSync(fd);
  }
};
const fileAt = (path: string, abs: string): SourceFile => {
  const st = statSync(abs);
  return { path, size: st.size, stamp: `${st.size}:${st.mtimeMs}`, read: async (o, l) => part(abs, o, l) };
};

function sourceOf(dataDir: string, work: string, about: About, changed: number[]): BackupSource & { close(): void } {
  const path = join(dataDir, "ducter.db");
  const db = new Database(path, constants.SQLITE_OPEN_READWRITE); // to read it with its -wal; it writes nothing
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = 1");
  const rows = db.query("SELECT seq, ts, persona, stream, origin, kind, body, supersedes FROM events WHERE seq >= ? ORDER BY seq LIMIT ?");
  const line = db.query("SELECT ts, origin, kind FROM events WHERE seq = ?");
  const all = [...carried(dataDir, { includeBrowser: false, platform: process.platform, env: process.env })];
  const sizeAt = (p: string) => statSync(p, { throwIfNoEntry: false })?.size ?? 0;
  const snapshot = (name: string, abs: string): SourceFile => {
    const to = join(work, name);
    rmSync(to, { force: true });
    snapshotDb(abs, to);
    return { ...fileAt(name, to), stamp: undefined } as SourceFile;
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
      line(seq) {
        const r = line.get(seq) as { ts: string; origin: string; kind: string } | null;
        return r ? lineOf(seq, r.ts, r.origin, r.kind) : undefined;
      },
      rows: (from, limit) => rows.values(from, limit) as LogRow[],
      changed,
    },
    *files() {
      if (existsSync(join(dataDir, "devices.db"))) yield snapshot("devices.db", join(dataDir, "devices.db"));
      for (const f of all) {
        if (!statSync(f.abs, { throwIfNoEntry: false })) continue; // gone since
        if (f.kind === "db") yield snapshot(f.path, f.abs);
        else if (f.plain) {
          let open: Buffer | undefined;
          yield { ...fileAt(f.path, f.abs), saved: true, read: async (o, l) => (open ??= f.plain!()).subarray(o, o + l) };
        } else yield fileAt(f.path, f.abs);
      }
    },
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

/** What was forgotten here since the backups last heard of it. */
function forgotten(dataDir: string, after: number): { seqs: number[]; n: number } {
  const db = new Database(join(dataDir, "ducter.db"), constants.SQLITE_OPEN_READWRITE);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA query_only = 1");
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forgotten'").get()) return { seqs: [], n: after };
    const rows = db.query("SELECT n, seq FROM forgotten WHERE n > ? ORDER BY n").all(after) as { n: number; seq: number }[];
    return { seqs: [...new Set(rows.map((r) => r.seq))], n: rows.at(-1)?.n ?? after };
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
  const now = o.now ?? Date.now;
  const c = readConfig(dataDir);
  const home = () => moveStand(dataDir) === "home" && existsSync(join(dataDir, "ducter.db"));
  if (!c?.on || !home()) return { ok: false, quiet: true };
  const unlock = sendLock(dataDir, BACKUP_LOCK);
  if (!unlock) return { ok: false, quiet: true };
  const status = readStatus(dataDir);
  const work = join(dataDir, BACKUP_WORK);
  mkdirSync(work, { recursive: true, mode: 0o700 });
  let source: ReturnType<typeof sourceOf> | undefined;
  try {
    const master = readMaster(dataDir);
    if (!master) throw new Error("the backups' key isn't here");
    const key = keyFrom(master);
    const place = openWhere(c.on.where, bucketKey(dataDir), o);
    const lock = await place.get(KEY_FILE);
    if (lock && !isKeyOf(master, lock)) throw new PlaceError("another");
    if (!lock) {
      // Emptied since: it begins again.
      await place.put(KEY_FILE, Buffer.from(c.lock, "base64"));
      await leaveNote(place);
    }
    const store = remembering(place, join(work, `lists-${Bun.hash(JSON.stringify(c.on.where)).toString(36)}`));
    const { seqs, n } = forgotten(dataDir, status.forgot ?? 0);
    source = sourceOf(dataDir, work, aboutHome(dataDir, await redoOf(work, o, now())), seqs);
    const sleep = pace(o.share ?? 0.25);
    const rest = async () => {
      if (!home()) throw new Stopped();
      await sleep();
    };
    const r = await writeBackup({ store, key, writer: c.writer, source, now: now(), rest, ...(c.after ? { after: c.after } : {}), ...(o.pieceBytes ? { pieceBytes: o.pieceBytes } : {}), ...(o.said ? { said: o.said } : {}) });
    if (!r.ok) throw new PlaceError("another", r.backup.at);
    const last = { at: r.backup.at, sent: r.sent, name: r.name };
    writeStatus(dataDir, { last, tried: last.at, forgot: status.forgot ?? 0 });
    // It is made: what comes after is done again the next night if it doesn't work out now.
    try {
      if (seqs.length) await forgetRows({ store, key, seqs, log: source.log, rest });
      writeStatus(dataDir, { last, tried: last.at, forgot: n });
      if ("root" in c.on.where) sweepFolder(c.on.where.root, now());
      await sweep({ store, key, now: now(), later: (e) => e instanceof StoreError && (e.why === "locked" || e.why === "key_refused") });
    } catch (e) {
      if (e instanceof Stopped) throw e;
      console.warn(`[backup] made, but the clearing waits for the next one: ${(e as Error).message}`);
    }
    return { ok: true, ...last };
  } catch (e) {
    if (e instanceof Stopped || !home()) return { ok: false, quiet: true };
    const why = whyOf(e);
    if (why === "failed") console.warn(`[backup] ${(e as Error).message}`);
    noteTrouble(dataDir, why, now());
    return { ok: false, why };
  } finally {
    source?.close();
    unlock();
  }
}
export function noteTrouble(dataDir: string, why: BackupWhy, now: number): void {
  const s = readStatus(dataDir);
  const at = new Date(now).toISOString();
  writeStatus(dataDir, { ...s, tried: at, trouble: { why, since: s.trouble?.since ?? at, days: [...new Set([...(s.trouble?.days ?? []), at.slice(0, 10)])].slice(-30), tries: (s.trouble?.tries ?? 0) + 1 } });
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
  /** key.json there. */
  lock?: Uint8Array;
}

/** The folder or bucket a pick means. Nothing is made there. */
async function meant(dataDir: string, pick: PlacePick, o: EngineOpts): Promise<{ place: Omit<BackupPlace, "at">; dirs: string[] } | { place: BackupPlace; bucket: Omit<Bucket, "prefix">; key: BucketKey }> {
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
  if (isOurs(basename(path))) path = resolve(path, "..");
  if (existsSync(dataDir) && (path + sep).startsWith(realpathSync(dataDir) + sep)) throw new PlaceError("bad_place"); // in what it keeps
  const drive = known.find((k) => k.path === path);
  return { place: describe(path, dataDir, known), dirs: drive ? inside(drive) : [path] };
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

const PREFIX = (n: number) => (n === 1 ? "ducter-backup/" : `ducter-backup-${n}/`);
const FOLDER = (n: number) => (n === 1 ? OUR_FOLDER : `${OUR_FOLDER} ${n}`);

/** Every folder of ours there, with its key.json. */
export async function spotsOf(dataDir: string, pick: PlacePick, o: EngineOpts): Promise<{ place: Omit<BackupPlace, "at">; spots: Spot[]; next: () => Spot; key?: BucketKey; at: (w: Where) => string }> {
  const m = await meant(dataDir, pick, o);
  const spots: Spot[] = [];
  if ("bucket" in m) {
    let n = 1;
    const spot = (): Spot => ((where) => ({ where, store: openWhere(where, m.key, o) }))({ bucket: { ...m.bucket, prefix: PREFIX(n) } });
    for (; ; n++) {
      const s = spot();
      const lock = await s.store.get(KEY_FILE);
      if (!lock) break;
      spots.push({ ...s, lock });
    }
    return { place: m.place, spots, next: spot, key: m.key, at: () => m.place.at };
  }
  const used = new Set<string>();
  for (const dir of m.dirs) {
    for (const name of attempt(() => readdirSync(dir)).filter(isOurs)) {
      const root = join(dir, name);
      used.add(root);
      const store = openWhere({ root }, undefined, o);
      const lock = await store.get(KEY_FILE);
      if (lock) spots.push({ where: { root }, store, lock });
      // One of ours that never got its key: a kill while it was set up.
      else if (!(await store.list("m/")).length) used.delete(root);
    }
  }
  const next = (): Spot => {
    let last: unknown;
    for (const dir of m.dirs)
      for (let n = 1; ; n++) {
        const root = join(dir, FOLDER(n));
        if (used.has(root)) continue;
        try {
          if (!existsSync(root)) mkdirSync(root, { mode: 0o700 });
          return { where: { root }, store: openWhere({ root }, undefined, o) };
        } catch (e) {
          last = e; // Google's own top levels take nothing: the next one
          break;
        }
      }
    return attempt(() => {
      throw last;
    });
  };
  return { place: m.place, spots, next, at: (w) => ("root" in w ? w.root : "") };
}

export type SetUp = { ok: true; place: BackupPlace; /** Made now, to be shown once. */ passphrase?: string } | { ok: false; why: BackupWhy; last?: string };

/** Checks a place and makes it the one. Until its last step nothing here changes, and backups go on where they were. */
export async function setUpBackup(dataDir: string, pick: PlacePick, o: EngineOpts & { beside?: boolean } = {}): Promise<SetUp> {
  try {
    const at = await spotsOf(dataDir, pick, o);
    // The key first, on this disk: one that is there and not here opens nothing.
    let master = readMaster(dataDir);
    if (!master) writeMaster(dataDir, (master = newMaster()));
    const was = readConfig(dataDir);
    let spot = at.spots.find((s) => isKeyOf(master, s.lock!));
    const mine = Boolean(spot);
    if (!spot && at.spots.length && !o.beside) {
      const lists = await at.spots[0]!.store.list("m/");
      const last = lists.reduce((t, x) => Math.max(t, x.at), 0);
      throw new PlaceError("another", last ? new Date(last).toISOString() : undefined);
    }
    spot ??= at.next();
    const place: BackupPlace = { ...at.place, at: at.at(spot.where) };
    // The passphrase the person has goes on opening all of it, wherever they go next.
    const known = was?.written && was.lock ? Buffer.from(was.lock, "base64") : undefined;
    const same = known && isKeyOf(master, known) && (was!.on || (mine && known.equals(spot.lock!))) ? known : undefined;
    const passphrase = same ? undefined : newPassphrase();
    const lock: Buffer = same ?? lockMaster(master, passphrase!);
    if (!spot.lock || !lock.equals(spot.lock)) await spot.store.put(KEY_FILE, lock);
    // It takes, keeps and gives back.
    if (!lock.equals((await spot.store.get(KEY_FILE)) ?? new Uint8Array())) throw new StoreError("failed", "it gave back something else");
    const newest = (await spot.store.list("m/")).sort((a, b) => (a.name < b.name ? 1 : -1))[0];
    if (!mine) await leaveNote(spot.store);
    if (at.key) writeBucketKey(dataDir, at.key);
    writeConfig(dataDir, { v: 1, on: { place, where: spot.where }, writer: was?.writer ?? newWriter(), lock: lock.toString("base64"), written: !passphrase, ...(was?.after ? { after: was.after } : {}) });
    if (!at.key) writeBucketKey(dataDir, undefined);
    // Nothing older is in a new place; one of ours may hold what was forgotten while it wasn't used.
    writeStatus(dataDir, { ...(newest ? { last: { at: new Date(newest.at).toISOString(), sent: 0, name: newest.name } } : {}), forgot: mine || !existsSync(join(dataDir, "ducter.db")) ? 0 : forgotten(dataDir, 0).n });
    return { ok: true, place, ...(passphrase ? { passphrase } : {}) };
  } catch (e) {
    const why = whyOf(e);
    if (why === "failed") console.warn(`[backup] setting up: ${(e as Error).message}`);
    return { ok: false, why, ...(e instanceof PlaceError && e.last ? { last: e.last } : {}) };
  }
}
export const newWriter = () => randomBytes(6).toString("hex");

/** Another passphrase for the same key. Killed half way: the page says it has to be made again. */
export async function newLock(dataDir: string, o: EngineOpts = {}): Promise<{ ok: true; passphrase: string } | { ok: false; why: BackupWhy }> {
  try {
    const c = readConfig(dataDir);
    const master = readMaster(dataDir);
    if (!c?.on || !master) throw new Error("backups are off");
    const store = openWhere(c.on.where, bucketKey(dataDir), o);
    const there = await store.get(KEY_FILE);
    if (there && !isKeyOf(master, there)) throw new PlaceError("another");
    const passphrase = newPassphrase();
    const lock = lockMaster(master, passphrase);
    writeConfig(dataDir, { ...c, written: false });
    await store.put(KEY_FILE, lock);
    writeConfig(dataDir, { ...c, lock: lock.toString("base64"), written: false });
    return { ok: true, passphrase };
  } catch (e) {
    return { ok: false, why: whyOf(e) };
  }
}

/** No more backups. What is there stays, and so does its key here: turned on again there, they go on. */
export function stopBackups(dataDir: string): void {
  const c = readConfig(dataDir);
  if (!c?.on) return;
  const last = readStatus(dataDir).last?.at;
  const { on, ...rest } = c;
  writeConfig(dataDir, { ...rest, left: { ...on, ...(last ? { last } : {}) } });
  writeBucketKey(dataDir, undefined);
  rmSync(join(dataDir, BACKUP_STATUS), { force: true });
}
