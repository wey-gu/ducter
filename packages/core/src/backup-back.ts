// D1212 (design/backup.md "Bringing it back"): what a place holds for this passphrase, and one of those backups put
// beside this folder as a bundle is (`<folder>.coming`, then `.incoming`; move-state.ts). Everything is read, checked
// and made whole there, search too; from then on it is an arrival like any other. In a process of its own.
import { Database } from "bun:sqlite";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { BackupDay } from "@ducter/protocol/src/arrive.ts";
import type { BackupPlace, BackupWhy, Missing, PlacePick, Some } from "@ducter/protocol/src/backup.ts";
import { type BackupConfig, BACKUP_FILE, BACKUP_STATUS, type BackupStatus, type EngineOpts, keysThere, locksIn, newWriter, openWhere, placeId, rememberPlace, spotsOf, type Where, whyOf, writeBucketKey, writeMaster } from "./backup-home.ts";
import { type Backup, DamagedError, type FilePart, idOf, isKeyFile, keyFrom, lineOf, logRows, MISSING, newSeen, numberOf, openLock, ours, packKeys, readPiece, Shelf, TABLES, whole, withoutOf } from "./backup-pieces.ts";
import { type BucketKey, StoreError } from "./backup-store.ts";
import { FORGOTTEN, indexEvents, openLog, SCHEMA_VERSION } from "./log.ts";
import { type BundleReadInput, finishReceived, FORBIDDEN_IN_BUNDLE, freeBytes, isSafeRel, logFacts, noSuchName, RECEIVE_HEADROOM, someOf } from "./move-bundle.ts";
import { comingLock, comingOf, incomingStand, isNewHome, moveStand, sweepComing, writeDurable } from "./move-state.ts";

/** Where the backups that were found are, for `bringBack`. Holds the bucket's key: never in a view. */
export interface FoundAt {
  where: Where;
  place: BackupPlace;
  key?: BucketKey;
}
/** `unread`: about when a newer one was made that can't be read or can't come back. */
export interface FoundThere {
  at: FoundAt;
  from: string;
  backups: BackupDay[];
  unread?: string;
}
/** `more`: the other folders there that this passphrase opens, the one that was last first. */
export type Looked = ({ ok: true; more?: FoundThere[] } & FoundThere) | { ok: false; why: BackupWhy };
/** The backup with this id, and the folder it is in. */
export function dayOf(l: Extract<Looked, { ok: true }>, id: string): { there: FoundThere; day: BackupDay } | undefined {
  for (const there of [l, ...(l.more ?? [])]) for (const day of there.backups) if (day.id === id) return { there, day };
  return undefined;
}

const openAny = (files: (Uint8Array | undefined)[], passphrase: string) => {
  for (const f of files) {
    const open = openLock(f, passphrase);
    if (open) return open;
  }
  return undefined;
};

export async function lookBack(dataDir: string, pick: PlacePick, passphrase: string, o: EngineOpts = {}): Promise<Looked> {
  try {
    const at = await spotsOf(dataDir, pick, o);
    if (!at.spots.length) return { ok: false, why: "nothing" };
    let opened = false;
    let damaged = false;
    let newer: string | undefined;
    const found: FoundThere[] = [];
    for (const s of at.spots) {
      // A key file that isn't whole says nothing about the passphrase.
      const whole_ = s.keys.files.some((f) => f && isKeyFile(f));
      if (!whole_) damaged = true;
      const master = openAny(s.keys.files, passphrase)?.master;
      if (!master) continue;
      opened = true;
      const shelf = await new Shelf(s.store, keyFrom(master)).open();
      const late = shelf.lists.find(({ b }) => b.about.schema > SCHEMA_VERSION);
      if (late) {
        newer = late.b.at;
        continue;
      }
      const all = await whole(shelf);
      const good = all.filter((x) => !x.broken);
      // The place's own time of a list that doesn't open is about when it was made.
      const bad = [...all.filter((x) => x.broken).map((x) => ({ name: x.name, at: x.b.at })), ...shelf.damaged.map((x) => ({ name: x.name, at: new Date(x.at).toISOString() }))].sort((a, b) => (a.name < b.name ? 1 : -1))[0];
      damaged ||= Boolean(bad);
      if (!good.length) continue;
      const place = { ...at.place, at: at.at(s.where) };
      found.push({
        at: { where: s.where, place, ...(at.key ? { key: at.key } : {}) },
        from: good[0]!.b.about.computer,
        backups: good.map(({ name, b, missing, without }) => ({ id: name, at: b.at, entries: b.log.events, bytes: b.bytes, ...(without.length ? { without: without.length } : {}), ...(missing ? { missing } : {}) })),
        ...(bad && numberOf(bad.name) > numberOf(good[0]!.name) ? { unread: bad.at } : {}),
      });
    }
    // The one that was last first; never a word less about the others: only the person knows which is theirs.
    found.sort((a, b) => (a.backups[0]!.at < b.backups[0]!.at ? 1 : -1));
    const ids = new Set<string>();
    // A folder that was copied has the same names in it.
    for (const [i, f] of found.entries()) for (const b of f.backups) ids.has(b.id) ? (b.id = `${b.id}#${i}`) : ids.add(b.id);
    const [first, ...more] = found;
    if (first && newer && newer > first.backups[0]!.at) first.unread ??= newer;
    if (first) return { ok: true, ...first, ...(more.length ? { more } : {}) };
    return { ok: false, why: newer ? "newer" : opened ? (damaged ? "damaged" : "nothing") : damaged ? "damaged" : "passphrase" };
  } catch (e) {
    return { ok: false, why: whyOf(e) };
  }
}

/** `without`: files that aren't in it or went bad in the place. `missing`: stretches of the Log that did; their numbers are held (MISSING). Everything else is here as it was. */
export type Brought = { ok: true; events: number; files: number; at: string; without?: Some; missing?: Missing[] } | { ok: false; why: BackupWhy | "not_empty" /** Another one is being brought to this folder right now. */ | "busy"; need?: number; free?: number };

export interface BringInput extends EngineOpts {
  dataDir: string;
  at: FoundAt;
  passphrase: string;
  id: string;
  move?: BundleReadInput["move"];
  /** `checking`: every byte is here; search is being made. */
  said?: (got: number, size: number, checking: boolean) => void;
  still?: () => boolean;
  freeBytes?: number;
  machine?: string;
  platform?: NodeJS.Platform;
}

/** A disk's own fault, told apart from the place's. */
class DiskError extends Error {
  constructor(
    readonly full: boolean,
    /** Only this name can't be here: it is another one's already (a Mac's disk doesn't tell a.jpg from A.jpg), or not one at all. */
    readonly name_: boolean,
  ) {
    super("disk");
  }
}
const disk = <T>(f: () => T): T => {
  try {
    return f();
  } catch (e) {
    throw new DiskError((e as { code?: string }).code === "ENOSPC" || /disk is full/i.test((e as Error).message), noSuchName(e));
  }
};

export async function bringBack(o: BringInput): Promise<Brought> {
  const target = resolve(o.dataDir);
  const taken = () => moveStand(target) === "held" || (moveStand(target) === "home" && !isNewHome(target)) || incomingStand(target) === "arrived" || o.still?.() === false;
  if (taken()) return { ok: false, why: "not_empty" };
  const staging = comingOf(target);
  let unlock: (() => void) | undefined;
  try {
    unlock = comingLock(target);
  } catch (e) {
    return { ok: false, why: whyOf(e) };
  }
  if (!unlock) return { ok: false, why: "busy" };
  let done = false;
  /** Cleared since it was offered: a night can be at it meanwhile, on a computer that still runs. */
  let cleared: () => Promise<boolean> = async () => false;
  try {
    const store = openWhere(o.at.where, o.at.key, o);
    const keys = await keysThere(store);
    const open = openAny(keys.files, o.passphrase);
    if (!keys.lock || !open) return { ok: false, why: !keys.lock ? "nothing" : isKeyFile(keys.lock) ? "passphrase" : "damaged" };
    const { master, lock } = open;
    const key = keyFrom(master);
    // All the lists: one can say what another's stretch became since.
    const id = o.id.split("#")[0]!;
    cleared = async () => !(await store.get(id));
    const shelf = new Shelf(store, key, o.now);
    await shelf.look([id]);
    const b = shelf.lists.find((x) => x.name === id)?.b;
    if (!b) throw new DamagedError(id);
    if (b.about.schema > SCHEMA_VERSION) return { ok: false, why: "newer" };
    const seen = new Set<string>();
    for (const f of b.files) {
      if (!isSafeRel(f.path, "linux") || seen.has(f.path) || FORBIDDEN_IN_BUNDLE.has(f.path) || /^(kept-keys|task-keys)\//.test(f.path) || (f.saved && !f.path.startsWith("saved/"))) throw new DamagedError(f.path);
      seen.add(f.path);
    }
    const log = b.log.parts.reduce((n, p) => n + p.size, 0);
    // The events, and as much again twice for search and its indexes (research/335 §4), or what it was there.
    const need = b.bytes - log + Math.max(3 * log, b.log.file ?? 0) + RECEIVE_HEADROOM;
    const free = o.freeBytes ?? freeBytes(dirname(staging));
    if (free !== undefined && free < need) return { ok: false, why: "no_space", need, free };

    sweepComing(target);
    disk(() => mkdirSync(staging, { recursive: true, mode: 0o700 }));
    let got = 0;
    const have = (n: number) => {
      if (taken()) throw new Error("not any more");
      o.said?.((got += n), b.bytes, false);
    };
    const put = async (f: FilePart, to = join(staging, f.path)) => {
      disk(() => mkdirSync(dirname(to), { recursive: true, mode: 0o700 }));
      const fd = disk(() => openSync(to, "wx", 0o600));
      try {
        let size = 0;
        for (const p of f.pieces) {
          const bytes = await readPiece(store, key, p);
          disk(() => {
            for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at);
          });
          size += bytes.length;
          have(bytes.length);
        }
        if (size !== f.size) throw new DamagedError(f.path);
        disk(() => fsyncSync(fd));
      } finally {
        closeSync(fd);
      }
    };
    const without = withoutOf(b);
    const bad: string[] = [];
    for (const f of b.files)
      try {
        // A name that would be a path of its own on this system.
        if (!isSafeRel(f.path, o.platform)) without.push(f.path);
        else await put(f);
      } catch (e) {
        // One photo that went bad there, or that has no name here, doesn't keep the rest of a life from coming back. It is said.
        if (e instanceof DamagedError) rmSync(join(staging, f.path), { force: true }), f.pieces.includes(e.message) && bad.push(e.message);
        else if (!(e instanceof DiskError && e.name_)) throw e;
        without.push(f.path);
      }
    let tables: string | undefined = join(staging, "backup-work", "tables.db");
    if (b.tables.pieces.length)
      await put(b.tables, tables).catch((e) => {
        if (!(e instanceof DamagedError)) throw e;
        tables = undefined;
        without.push(TABLES);
      });
    else tables = undefined;
    const badLog: string[] = [];
    const missing = await makeLog(join(staging, "ducter.db"), tables, b, () => logRows(store, key, b, shelf.lists, badLog), have, () => o.said?.(b.bytes, b.bytes, true));
    rmSync(join(staging, "backup-work"), { recursive: true, force: true });

    // Every one of them, as long as it was.
    for (const f of b.files) if (!without.includes(f.path) && lstatSync(join(staging, f.path), { throwIfNoEntry: false })?.size !== f.size) throw new DamagedError(f.path);

    // It goes on from the backup it was made of, in the same place, as a writer of its own.
    writeMaster(staging, master);
    writeBucketKey(staging, o.at.key);
    // Those there now are of the one that is gone, newer than this one or not: they are nobody at work.
    const n = Math.max(...(await store.list("m/")).filter((x) => ours(x.name)).map((x) => numberOf(x.name)), numberOf(id));
    writeDurable(join(staging, BACKUP_FILE), { v: 1, on: { place: o.at.place, where: o.at.where }, writer: newWriter(), began: { [placeId(o.at.where)]: { n, at: (o.now ?? Date.now)() } }, lock: packKeys({ id: idOf(master), locks: locksIn(master, keys).filter((l, i, all) => l.n >= lock.n && all.findIndex((x) => x.salt === l.salt) === i) }).toString("base64"), written: true } satisfies BackupConfig);
    // Nothing of a stretch that went bad there is taken over: this Log is the one that is whole now, holes and all.
    writeDurable(join(staging, BACKUP_STATUS), { last: { at: b.at, sent: 0, name: id }, ...(badLog.length ? {} : { same: id }) } satisfies BackupStatus);
    const day = new Date((o.now ?? Date.now)()).toISOString().slice(0, 10);
    if (badLog.length || bad.length) rememberPlace(staging, o.at.where, { ...newSeen(), bad: Object.fromEntries([...badLog, ...bad].map((x) => [x, [day]])) });

    const facts = logFacts(join(staging, "ducter.db"));
    const { computer, os, partner, left, redo } = b.about;
    const fin = finishReceived({ target, staging, about: { createdAt: b.at, from: { computer, os, partner }, left, log: facts, redo }, saved: b.files.filter((f) => f.saved && !without.includes(f.path)).map((f) => f.path), without, missing, backup: true, taken, ...(o.move ? { move: o.move } : {}), ...(o.machine ? { machine: o.machine } : {}) });
    if (!fin.ok) return { ok: false, why: fin.error === "not_empty" ? "not_empty" : "failed" };
    done = true;
    const some = without.length ? someOf(without) : undefined;
    return { ok: true, events: b.log.events, files: b.files.length, at: b.at, ...(some ? { without: some } : {}), ...(missing.length ? { missing } : {}) };
  } catch (e) {
    if (e instanceof DiskError) return { ok: false, why: e.full ? "no_space" : "failed" };
    if (taken()) return { ok: false, why: "not_empty" };
    // A place that said no is not a damaged backup; anything else that doesn't fit is.
    if (e instanceof StoreError || whyOf(e) === "newer") return { ok: false, why: whyOf(e) };
    try {
      return { ok: false, why: (await cleared()) ? "failed" : "damaged" };
    } catch (x) {
      return { ok: false, why: whyOf(x) };
    }
  } finally {
    if (!done) rmSync(staging, { recursive: true, force: true });
    unlock();
  }
}

/** The Log's file, from its events and its small tables. What couldn't be read is held by entries that say nothing, so every number after it is what it was. */
async function makeLog(path: string, tables: string | undefined, b: Backup, rows: () => ReturnType<typeof logRows>, have: (bytes: number) => void, checking: () => void): Promise<Missing[]> {
  const missing: Missing[] = [];
  disk(() => openLog({ path, persona: "" }).close()); // its tables and indexes, as this version makes them
  const db = new Database(path);
  try {
    // Nothing counts before the last sync, so nothing on the way is waited for.
    db.exec("PRAGMA synchronous = OFF; PRAGMA cache_size = -131072");
    const add = db.prepare("INSERT INTO events (seq, ts, persona, stream, origin, kind, body, supersedes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    const holes: { from: number; to: number }[] = [];
    for await (const { from, to, size, rows: some } of rows()) {
      if (some) disk(() => db.transaction(() => some.forEach((r) => add.run(...r)))());
      else if (holes.at(-1)?.to === from - 1) holes.at(-1)!.to = to;
      else holes.push({ from, to });
      have(size);
    }
    const near = (how: string, seq: number) => db.query(`SELECT ts, persona FROM events WHERE seq ${how} LIMIT 1`).get(seq) as { ts: string; persona: string } | null;
    const lastIsHole = holes.at(-1)?.to === b.log.events;
    if (holes.length && !near("> ? ORDER BY seq", 0)) throw new DamagedError("nothing of the Log");
    for (const { from, to } of holes) {
      const before = near("< ? ORDER BY seq DESC", from);
      const after = near("> ? ORDER BY seq", to);
      missing.push({ entries: to - from + 1, ...(before ? { from: before.ts } : {}), to: after?.ts ?? b.at });
      const { ts, persona } = (before ?? after)!;
      disk(() => db.transaction(() => { for (let n = from; n <= to; n++) add.run(n, ts, persona, "backup", "system", MISSING, "{}", null); })());
    }
    if (tables) disk(() => {
      db.query("ATTACH ? AS s").run(tables);
      const cols = (of: string, t: string) => (db.query(`SELECT name FROM pragma_table_info(?, ?)`).all(t, of) as { name: string }[]).map((c) => c.name);
      for (const t of db.query("SELECT name, sql FROM s.sqlite_master WHERE type = 'table'").all() as { name: string; sql: string }[]) {
        const q = `"${t.name.replaceAll('"', '""')}"`;
        if (!db.query("SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?").get(t.name)) db.exec(t.sql);
        const both = cols("s", t.name).filter((c) => cols("main", t.name).includes(c)).map((c) => `"${c.replaceAll('"', '""')}"`).join(", ");
        db.exec(`INSERT OR REPLACE INTO main.${q} (${both}) SELECT ${both} FROM s.${q}`);
      }
      db.exec("DETACH s");
    });
    checking();
    const forgot = b.log.parts.flatMap((p) => p.forgot ?? []);
    if (forgot.length)
      disk(() => {
        db.exec(FORGOTTEN);
        for (const s of forgot) db.query("INSERT INTO forgotten (seq) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM forgotten WHERE seq = ?)").run(s, s);
      });
    const last = db.query("SELECT seq, ts, origin, kind FROM events ORDER BY seq DESC LIMIT 1").get() as { seq: number; ts: string; origin: string; kind: string } | null;
    if ((last?.seq ?? 0) !== b.log.events || (last && !lastIsHole && lineOf(last.seq, last.ts, last.origin, last.kind) !== b.log.last)) throw new DamagedError("the end");
    disk(() => indexEvents(db));
    disk(() => db.exec("PRAGMA synchronous = FULL; PRAGMA wal_checkpoint(TRUNCATE)"));
  } finally {
    db.close();
  }
  for (const f of [`${path}-wal`, `${path}-shm`]) if (existsSync(f) && !statSync(f).size) rmSync(f, { force: true });
  const fd = openSync(path, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return missing;
}
